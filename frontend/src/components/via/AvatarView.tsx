import React, { useDeferredValue, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Button, Checkbox, Dropdown, Input, Progress } from 'antd';
import { CameraOutlined, DownOutlined, FlagOutlined, PlusOutlined, RobotOutlined, SearchOutlined } from '@ant-design/icons';
import {
  type FanpageItem,
  type MotherViaAccount,
  ShowMoreButton,
  ViaPicker,
  fbAvatarSrc,
  useIncrementalList,
  viaHasCookie,
} from './viaShared';

type AvatarState = 'has' | 'missing' | 'unchecked';

const STATES: { key: AvatarState; label: string; dot: string; text: string }[] = [
  { key: 'missing', label: 'Chưa có avatar', dot: 'bg-rose-400', text: 'text-rose-300' },
  { key: 'has', label: 'Có avatar', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  { key: 'unchecked', label: 'Chưa kiểm tra', dot: 'bg-slate-500', text: 'text-slate-400' },
];

interface Props {
  vias: MotherViaAccount[];
  via: MotherViaAccount | null;
  onSelectVia: (via: MotherViaAccount) => void;
  onAddVia: () => void;
  onUpdateCookie: (via: MotherViaAccount) => void;
  onOpenFanpages: () => void;
  realAvatars: Record<string, string>;
  avatarVersions: Record<string, number>;
  stateOf: (id: string) => AvatarState;
  selectedIds: Set<string>;
  onSelectedChange: (ids: Set<string>) => void;
  /** Avatar check running now, if any */
  progress: { done: number; total: number; has: number; missing: number; viaName: string } | null;
  allViasProgress: { viaIndex: number; viaTotal: number } | null;
  onCheck: (ids: string[]) => void;
  onCheckAllVias: (onlyUnchecked: boolean) => void;
  onStop: () => void;
  onPreviewAvatar: (id: string) => void;
  onChangeViaAvatar: (via: MotherViaAccount) => void;
  onChangeAvatars: (pages: FanpageItem[], source: 'upload' | 'ai') => void;
}

/** Menu page "Đổi avatar": check which Pages lack a picture, pick Pages, change them */
const AvatarView: React.FC<Props> = ({
  vias,
  via,
  onSelectVia,
  onAddVia,
  onUpdateCookie,
  onOpenFanpages,
  realAvatars,
  avatarVersions,
  stateOf,
  selectedIds,
  onSelectedChange,
  progress,
  allViasProgress,
  onCheck,
  onCheckAllVias,
  onStop,
  onPreviewAvatar,
  onChangeViaAvatar,
  onChangeAvatars,
}) => {
  const [filter, setFilter] = useState<'all' | AvatarState>('all');
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query).toLowerCase().trim();

  const pages = via?.scannedPages || [];
  const byState = (state: AvatarState) => pages.filter((p) => stateOf(p.id) === state);
  const counts = { has: byState('has').length, missing: byState('missing').length, unchecked: byState('unchecked').length };
  const shown = useMemo(
    () =>
      pages.filter(
        (p) =>
          (filter === 'all' || stateOf(p.id) === filter) &&
          (!q || (p.name || '').toLowerCase().includes(q) || p.id.includes(q))
      ),
    [pages, filter, q, stateOf]
  );
  const list = useIncrementalList(shown, `${via?.uid}|${filter}|${q}`);

  if (!via) {
    return (
      <div className="app-surface rounded-2xl py-14 text-center">
        <div className="text-sm font-semibold text-slate-200">Chưa có Via nào</div>
        <p className="mb-4 mt-1 text-[13px] text-slate-400">Cần một Via có cookie để đổi avatar.</p>
        <Button type="primary" icon={<PlusOutlined />} onClick={onAddVia}>Thêm Via</Button>
      </div>
    );
  }

  const hasCookie = viaHasCookie(via);
  const busy = Boolean(progress || allViasProgress);
  const selected = pages.filter((p) => selectedIds.has(p.id));
  const shownSelected = shown.filter((p) => selectedIds.has(p.id)).length;
  const toggle = (ids: string[], checked: boolean) => {
    const next = new Set(selectedIds);
    ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
    onSelectedChange(next);
  };

  return (
    <div className="space-y-4 pb-16">
      <div className="app-surface flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
        <ViaPicker vias={vias} via={via} onSelect={onSelectVia} realAvatars={realAvatars} avatarVersions={avatarVersions} />
        <Button icon={<CameraOutlined />} disabled={!hasCookie || busy} onClick={() => onChangeViaAvatar(via)}>
          Đổi avatar của Via
        </Button>
      </div>

      {!hasCookie && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3">
          <div className="text-[13px] text-amber-100">
            Via này chưa có cookie nên chưa kiểm tra hay đổi avatar được.
          </div>
          <Button type="primary" onClick={() => onUpdateCookie(via)}>Cập nhật cookie</Button>
        </div>
      )}

      {busy && (
        <div className="app-surface flex flex-wrap items-center gap-4 rounded-2xl px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-slate-100">
              Đang kiểm tra avatar{progress ? ` · Via ${progress.viaName}` : ''}
              {allViasProgress ? ` (Via ${allViasProgress.viaIndex}/${allViasProgress.viaTotal})` : ''}
            </div>
            {progress && (
              <>
                <Progress
                  percent={Math.round((progress.done / Math.max(1, progress.total)) * 100)}
                  showInfo={false}
                  size="small"
                  className="m-0"
                />
                <div className="text-xs text-slate-400 tabular-nums">
                  {progress.done}/{progress.total} trang · {progress.has} có avatar · {progress.missing} chưa có
                </div>
              </>
            )}
          </div>
          <Button danger onClick={onStop}>Dừng</Button>
        </div>
      )}

      {/* Step 1 */}
      <section className="app-surface rounded-2xl px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="m-0 text-sm font-semibold text-slate-100">1. Tìm trang thiếu avatar</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Dropdown
              trigger={['click']}
              disabled={busy}
              menu={{
                items: [
                  { key: 'selected', label: `Trang đang chọn (${selected.length})`, disabled: !hasCookie || selected.length === 0 },
                  { key: 'all', label: `Kiểm tra lại cả ${pages.length} trang`, disabled: !hasCookie || pages.length === 0 },
                  { type: 'divider' },
                  { key: 'vias-unchecked', label: 'Tất cả Via: trang chưa kiểm tra' },
                  { key: 'vias-all', label: 'Tất cả Via: kiểm tra lại hết' },
                ],
                onClick: ({ key }) => {
                  if (key === 'selected') onCheck(selected.map((p) => p.id));
                  else if (key === 'all') onCheck(pages.map((p) => p.id));
                  else onCheckAllVias(key === 'vias-unchecked');
                },
              }}
            >
              <Button>
                Khác <DownOutlined className="text-[10px]" />
              </Button>
            </Dropdown>
            <Button
              type={counts.unchecked > 0 ? 'primary' : 'default'}
              disabled={!hasCookie || busy || counts.unchecked === 0}
              onClick={() => onCheck(byState('unchecked').map((p) => p.id))}
            >
              {counts.unchecked > 0 ? `Kiểm tra ${counts.unchecked} trang` : 'Đã kiểm tra hết'}
            </Button>
          </div>
        </div>
      </section>

      {/* Step 2 */}
      <section className="app-surface rounded-2xl">
        <div className="space-y-3 px-4 py-4">
          <h3 className="m-0 text-sm font-semibold text-slate-100">2. Chọn trang</h3>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {[{ key: 'all' as const, label: 'Tất cả', dot: '' }, ...STATES].map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={filter === s.key}
                  onClick={() => setFilter(s.key)}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] cursor-pointer transition-colors ${
                    filter === s.key ? 'bg-white/15 font-medium text-slate-100' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s.dot && <span className={`h-2 w-2 rounded-full ${s.dot}`} />}
                  {s.label}
                  <span className="tabular-nums">{s.key === 'all' ? pages.length : counts[s.key]}</span>
                </button>
              ))}
            </div>
            <Input
              allowClear
              placeholder="Tìm theo tên hoặc ID"
              prefix={<SearchOutlined className="text-slate-400" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full sm:w-60"
            />
          </div>
          {shown.length > 0 && (
            <Checkbox
              checked={shownSelected === shown.length}
              indeterminate={shownSelected > 0 && shownSelected < shown.length}
              onChange={(e) => toggle(shown.map((p) => p.id), e.target.checked)}
            >
              Chọn cả {shown.length} trang{filter !== 'all' || q ? ' đang lọc' : ''}
            </Checkbox>
          )}
        </div>

        {list.visible.map((p) => {
          const state = STATES.find((s) => s.key === stateOf(p.id))!;
          return (
            <div key={p.id} className="flex items-center gap-3 border-t border-white/[0.06] px-4 py-2.5">
              <Checkbox
                checked={selectedIds.has(p.id)}
                onChange={(e) => toggle([p.id], e.target.checked)}
                aria-label={`Chọn ${p.name || p.id}`}
              />
              <Avatar
                src={realAvatars[p.id] ? fbAvatarSrc(p.id, avatarVersions[p.id], realAvatars[p.id]) : undefined}
                icon={<FlagOutlined />}
                size={40}
                onClick={() => onPreviewAvatar(p.id)}
                className="shrink-0 cursor-zoom-in bg-slate-800 border border-slate-700"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-slate-100">{p.name || `Fanpage ${p.id}`}</div>
                <div className="flex flex-wrap items-center gap-x-3 text-xs text-slate-400 tabular-nums">
                  <span className={state.text}>{state.label}</span>
                </div>
              </div>
              <Button size="small" disabled={!hasCookie || busy} onClick={() => onChangeAvatars([p], 'upload')}>
                Đổi
              </Button>
            </div>
          );
        })}

        {shown.length === 0 && (
          <div className="border-t border-white/[0.06] px-4 py-10 text-center text-[13px] text-slate-400">
            {pages.length === 0 ? (
              <>
                <div className="mb-3">Via này chưa có Fanpage nào.</div>
                <Button onClick={onOpenFanpages}>Sang trang Fanpage để quét</Button>
              </>
            ) : (
              'Không có trang nào khớp'
            )}
          </div>
        )}
        <div className="px-4 pb-3 empty:hidden">
          <ShowMoreButton remaining={list.remaining} onClick={list.showMore} />
        </div>
      </section>

      {/* Step 3: always in view. Rendered on <body> because the page's glass layers trap fixed and sticky elements */}
      {pages.length > 0 && createPortal(
        <section className="fixed bottom-4 left-24 right-4 z-20 mx-auto max-w-[720px] lg:left-[272px] flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-float px-4 py-3 shadow-2xl ring-1 ring-black/5">
          <div>
            <h3 className="m-0 text-sm font-semibold text-slate-100">3. Đổi avatar</h3>
            <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
              {selected.length === 0 ? (
                'Chưa chọn trang nào'
              ) : (
                <>
                  Đã chọn {selected.length} trang ·{' '}
                  <button type="button" className="text-blue-300 cursor-pointer" onClick={() => onSelectedChange(new Set())}>
                    Bỏ chọn
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              icon={<RobotOutlined />}
              disabled={!hasCookie || busy || selected.length === 0}
              onClick={() => onChangeAvatars(selected, 'ai')}
            >
              Ảnh AI
            </Button>
            <Button
              type="primary"
              icon={<CameraOutlined />}
              disabled={!hasCookie || busy || selected.length === 0}
              onClick={() => onChangeAvatars(selected, 'upload')}
            >
              Chọn ảnh{selected.length > 0 ? ` ${selected.length} trang` : ''}
            </Button>
          </div>
        </section>,
        document.body
      )}
    </div>
  );
};

export default AvatarView;
