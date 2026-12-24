import React, { useEffect, useMemo, useState } from 'react';
import { Avatar, Button, Select } from 'antd';
import { UserOutlined } from '@ant-design/icons';

export interface ViaAccount {
  id: number;
  userId?: number;
  platform?: string;
  platformAccountId?: string;
  pageName?: string;
  cookieString?: string;
  accessToken?: string;
  accountType?: string;
  tokenStatus?: string;
  proxyUrl?: string;
  tokenCheckedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FanpageItem {
  id: string;
  name: string;
  url: string;
  isProfile?: boolean;
}

export interface ChildAccountItem {
  id: number;
  platformAccountId: string;
  pageName: string;
  platform: string;
  accountType?: string;
  tokenStatus?: string;
  proxyUrl?: string;
}

export interface MotherViaAccount {
  id: number;
  uid: string;
  pageName: string;
  cookieString: string;
  proxyUrl?: string;
  tokenStatus: string;
  isProfileRow: boolean;
  rawAccounts: ViaAccount[];
  dbPages: ChildAccountItem[];
  dbGroups: ChildAccountItem[];
  scannedPages: FanpageItem[];
  totalUniquePagesCount: number;
}

export function parseFanpagesInput(text: string): FanpageItem[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const results: FanpageItem[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    let id = '';
    let name = '';
    let url = '';

    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      id = parts[0].replace(/^https?:\/\/[^/]+\//, '').replace(/profile\.php\?id=/, '');
      name = parts[1] || '';
    } else if (line.includes('facebook.com')) {
      url = line;
      const idMatch = line.match(/(?:id=|\/profile\.php\?id=|\/pages\/[^/]+\/|\/)([0-9]{8,})/);
      if (idMatch) {
        id = idMatch[1];
      } else {
        const vanityMatch = line.match(/facebook\.com\/([a-zA-Z0-9._-]+)/);
        id = vanityMatch ? vanityMatch[1] : '';
      }
      name = name || `Fanpage ${id}`;
    } else {
      id = line.replace(/[^0-9a-zA-Z._-]/g, '');
      name = `Fanpage ${id}`;
    }

    if (id && !seen.has(id)) {
      seen.add(id);
      results.push({
        id,
        name: name || `Fanpage ${id}`,
        url: url || `https://www.facebook.com/${id}`,
      });
    }
  }

  return results;
}

const LIST_STEP = 50;

// Render long lists in batches so the page opens fast for Vias with hundreds of Pages
export function useIncrementalList<T>(items: T[], resetKey: string, step = LIST_STEP) {
  const [limit, setLimit] = useState(step);
  useEffect(() => {
    setLimit(step);
  }, [resetKey, step]);
  const visible = useMemo(() => items.slice(0, limit), [items, limit]);
  return {
    visible,
    remaining: Math.max(0, items.length - limit),
    showMore: () => setLimit((prev) => prev + step),
  };
}

// Public picture of a profile/Page. Facebook now serves the grey silhouette here for most Pages,
// so a real picture URL read through a logged-in Via (`realUrl`, from /avatars/cache) is preferred.
export function fbGraphAvatarUrl(id: string, size = 'type=normal', version?: number) {
  return `https://graph.facebook.com/${id}/picture?${size}${version ? `&t=${version}` : ''}`;
}

// Lazy-loaded Facebook avatar: the browser only loads it when scrolled into view
// `version` busts the browser cache after the avatar was just changed
export function fbAvatarSrc(id?: string, version?: number, realUrl?: string) {
  if (!id || !/^[0-9]+$/.test(id)) return undefined;
  const graphUrl = fbGraphAvatarUrl(id, 'type=normal', version);
  return (
    <img
      key={`${version || 0}_${realUrl || ''}`}
      src={realUrl || graphUrl}
      loading="lazy"
      decoding="async"
      alt=""
      referrerPolicy="no-referrer"
      onError={(e) => {
        // fbcdn links expire after a while: fall back to the public picture
        if (realUrl && e.currentTarget.src !== graphUrl) e.currentTarget.src = graphUrl;
        else e.currentTarget.style.visibility = 'hidden';
      }}
    />
  );
}

export const ShowMoreButton: React.FC<{ remaining: number; onClick: () => void }> = ({ remaining, onClick }) =>
  remaining > 0 ? (
    <Button
      block
      size="small"
      onClick={onClick}
      className="bg-slate-900 border-slate-700 hover:border-cyan-500 text-cyan-300 text-xs rounded-lg"
    >
      Xem thêm ({remaining} còn lại)
    </Button>
  ) : null;

export const viaHasCookie = (via?: { cookieString?: string } | null) => /c_user=/.test(via?.cookieString || '');

/** Chooses which Via the Fanpage and avatar pages work on */
export const ViaPicker: React.FC<{
  vias: MotherViaAccount[];
  via: MotherViaAccount | null;
  onSelect: (via: MotherViaAccount) => void;
  realAvatars: Record<string, string>;
  avatarVersions: Record<string, number>;
}> = ({ vias, via, onSelect, realAvatars, avatarVersions }) => (
  <div className="flex items-center gap-3 min-w-0">
    <Avatar
      src={fbAvatarSrc(via?.uid, via ? avatarVersions[via.uid] : 0, via ? realAvatars[via.uid] : undefined)}
      icon={<UserOutlined />}
      size={40}
      className="shrink-0 bg-slate-800 border border-slate-700"
    />
    <Select
      showSearch
      aria-label="Chọn Via"
      placeholder="Chọn Via"
      value={via?.uid}
      optionFilterProp="label"
      onChange={(uid) => {
        const next = vias.find((v) => v.uid === uid);
        if (next) onSelect(next);
      }}
      options={vias.map((v) => ({
        value: v.uid,
        label: `${v.pageName || `Via ${v.uid}`} · ${v.scannedPages.length} Page${viaHasCookie(v) ? '' : ' · chưa có cookie'}`,
      }))}
      className="w-full sm:w-80"
    />
  </div>
);
