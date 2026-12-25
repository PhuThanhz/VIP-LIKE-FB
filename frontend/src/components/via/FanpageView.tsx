import React, { useDeferredValue, useMemo, useState } from 'react';
import { Avatar, Button, Input, message, Modal, Popconfirm, Segmented, Tooltip } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  FlagOutlined,
  LinkOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import {
  type FanpageItem,
  type MotherViaAccount,
  ShowMoreButton,
  ViaPicker,
  fbAvatarSrc,
  parseFanpagesInput,
  useIncrementalList,
  viaHasCookie,
} from './viaShared';

type Health = 'LIVE' | 'RESTRICTED' | 'NOT_FOUND';

const HEALTH: Record<Health, { label: string; className: string }> = {
  LIVE: { label: 'Hoạt động', className: 'text-emerald-400' },
  RESTRICTED: { label: 'Bị hạn chế', className: 'text-amber-400' },
  NOT_FOUND: { label: 'Không mở được', className: 'text-rose-400' },
};

interface Props {
  vias: MotherViaAccount[];
  via: MotherViaAccount | null;
  onSelectVia: (via: MotherViaAccount) => void;
  onAddVia: () => void;
  onUpdateCookie: (via: MotherViaAccount) => void;
  scanning: boolean;
  onScan: (via: MotherViaAccount) => void;
  checkingHealth: boolean;
  onCheckHealth: (pages: FanpageItem[]) => void;
  pageHealthMap: Record<string, Health>;
  realAvatars: Record<string, string>;
  avatarVersions: Record<string, number>;
  onPreviewAvatar: (id: string) => void;
  onAddPages: (pages: FanpageItem[]) => Promise<void>;
  onDeletePage: (id: string) => void;
  onClearPages: () => void;
  onDeleteSaved: (id: number) => void;
}

const copy = (text: string, done: string) => {
  navigator.clipboard.writeText(text);
  message.success(done);
};

/** Menu page "Fanpage": which Pages a Via manages */
const FanpageView: React.FC<Props> = ({
  vias,
  via,
  onSelectVia,
  onAddVia,
  onUpdateCookie,
  scanning,
  onScan,
  checkingHealth,
  onCheckHealth,
  pageHealthMap,
  realAvatars,
  avatarVersions,
  onPreviewAvatar,
  onAddPages,
  onDeletePage,
  onClearPages,
  onDeleteSaved,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'scanned' | 'saved'>('scanned');
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState('');
  const [exporting, setExporting] = useState(false);
  const q = useDeferredValue(query).toLowerCase().trim();

  const saved = useMemo(() => (via ? [...via.dbPages, ...via.dbGroups] : []), [via]);
  const groupIds = useMemo(() => new Set(via?.dbGroups.map((g) => g.id)), [via]);
  const pages = useMemo(
    () => (via?.scannedPages || []).filter((p) => !q || (p.name || '').toLowerCase().includes(q) || p.id.includes(q)),
    [via, q]
  );
  const savedRows = useMemo(
    () => saved.filter((p) => !q || (p.pageName || '').toLowerCase().includes(q) || p.platformAccountId.includes(q)),
    [saved, q]
  );
  const pageList = useIncrementalList(pages, `${via?.uid}|${q}`);
  const savedList = useIncrementalList(savedRows, `${via?.uid}|${q}`);
  const showSaved = tab === 'saved' && saved.length > 0;

  const exportLines = useMemo(() => {
    const names = new Map<string, string>();
    via?.dbPages.forEach((p) => names.set(p.platformAccountId, p.pageName || ''));
    via?.scannedPages.forEach((p) => names.set(p.id, p.name || ''));
    return [...names].map(([id, name]) => `${id} | ${name}`);
  }, [via]);

  const handleAdd = async () => {
    const parsed = parseFanpagesInput(addText);
    if (parsed.length === 0) {
      message.warning('Chưa có ID hoặc link Fanpage hợp lệ');
      return;
    }
    await onAddPages(parsed);
    setAddText('');
    setAdding(false);
  };

  if (!via) {
    return (
      <div className="app-surface rounded-2xl py-14 text-center">
        <div className="text-sm font-semibold text-slate-200">Chưa có Via nào</div>
        <p className="mb-4 mt-1 text-[13px] text-slate-400">Thêm Via trước, app sẽ quét Fanpage từ Via đó.</p>
        <Button type="primary" icon={<PlusOutlined />} onClick={onAddVia}>Thêm Via</Button>
      </div>
    );
  }

  const hasCookie = viaHasCookie(via);
  const total = via.scannedPages.length;

  return (
    <div className="space-y-4">
      <div className="app-surface flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
        <ViaPicker vias={vias} via={via} onSelect={onSelectVia} realAvatars={realAvatars} avatarVersions={avatarVersions} />
        <div className="flex flex-wrap items-center gap-2">
          <Button icon={<PlusOutlined />} onClick={() => setAdding(true)}>Thêm thủ công</Button>
          {hasCookie ? (
            <Button type="primary" icon={<SyncOutlined />} loading={scanning} onClick={() => onScan(via)}>
              {scanning ? 'Đang quét' : total > 0 ? 'Quét lại' : 'Quét Page'}
            </Button>
          ) : (
            <Button type="primary" onClick={() => onUpdateCookie(via)}>Cập nhật cookie để quét</Button>
          )}
        </div>
      </div>

      <section className="app-surface overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            {saved.length > 0 ? (
              <Segmented
                value={showSaved ? 'saved' : 'scanned'}
                onChange={(v) => setTab(v as typeof tab)}
                options={[
                  { label: `Đã quét (${total})`, value: 'scanned' },
                  { label: `Đã lưu (${saved.length})`, value: 'saved' },
                ]}
              />
            ) : (
              <h3 className="m-0 text-sm font-semibold text-slate-100">
                Fanpage <span className="font-normal text-slate-400 tabular-nums">{total}</span>
              </h3>
            )}
            <Input
              allowClear
              placeholder="Tìm theo tên hoặc ID"
              prefix={<SearchOutlined className="text-slate-400" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full sm:w-60"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tooltip title="Xem Page nào còn hoạt động, Page nào bị hạn chế">
              <Button
                icon={<SafetyCertificateOutlined />}
                loading={checkingHealth}
                disabled={total === 0}
                onClick={() => onCheckHealth(via.scannedPages)}
              >
                Kiểm tra
              </Button>
            </Tooltip>
            <Button icon={<CopyOutlined />} disabled={exportLines.length === 0} onClick={() => setExporting(true)}>
              Xuất ID
            </Button>
          </div>
        </div>

        {showSaved
          ? savedList.visible.map((p) => (
              <div key={p.id} className="flex items-center gap-3 border-t border-white/[0.06] px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-slate-100">{p.pageName}</div>
                  <div className="text-xs text-slate-400 tabular-nums">
                    {groupIds.has(p.id) ? 'Group' : 'Page'} · {p.platformAccountId}
                  </div>
                </div>
                <Popconfirm
                  title="Xóa khỏi database?"
                  onConfirm={() => onDeleteSaved(p.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                >
                  <Button size="small" type="text" icon={<DeleteOutlined />} aria-label="Xóa khỏi database" />
                </Popconfirm>
              </div>
            ))
          : pageList.visible.map((p) => {
              const health = HEALTH[pageHealthMap[p.id]];
              return (
                <div key={p.id} className="flex items-center gap-3 border-t border-white/[0.06] px-4 py-2.5">
                  <Avatar
                    src={realAvatars[p.id] ? fbAvatarSrc(p.id, avatarVersions[p.id], realAvatars[p.id]) : undefined}
                    icon={<FlagOutlined />}
                    size={36}
                    onClick={() => onPreviewAvatar(p.id)}
                    className="shrink-0 cursor-zoom-in bg-slate-800 border border-slate-700"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-slate-100">{p.name || `Fanpage ${p.id}`}</div>
                    <div className="flex flex-wrap items-center gap-x-3 text-xs text-slate-400 tabular-nums">
                      <span>{p.id}</span>
                      {health && <span className={health.className}>{health.label}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Tooltip title="Mở Page trên Facebook">
                      <Button
                        size="small"
                        type="text"
                        icon={<LinkOutlined />}
                        href={p.url || `https://www.facebook.com/${p.id}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Mở Page trên Facebook"
                      />
                    </Tooltip>
                    <Tooltip title="Sao chép ID">
                      <Button
                        size="small"
                        type="text"
                        icon={<CopyOutlined />}
                        onClick={() => copy(p.id, `Đã sao chép ID ${p.id}`)}
                        aria-label="Sao chép ID"
                      />
                    </Tooltip>
                    <Popconfirm
                      title="Gỡ Fanpage này khỏi Via?"
                      onConfirm={() => onDeletePage(p.id)}
                      okText="Gỡ"
                      cancelText="Hủy"
                      okButtonProps={{ danger: true }}
                    >
                      <Button size="small" type="text" icon={<DeleteOutlined />} aria-label="Gỡ khỏi Via" />
                    </Popconfirm>
                  </div>
                </div>
              );
            })}

        {(showSaved ? savedRows : pages).length === 0 && (
          <div className="border-t border-white/[0.06] px-4 py-10 text-center text-[13px] text-slate-400">
            {q
              ? 'Không có Fanpage nào khớp'
              : hasCookie
              ? 'Via này chưa có Fanpage. Bấm "Quét Page".'
              : 'Via này chưa có cookie nên chưa quét được Fanpage.'}
          </div>
        )}
        <div className="px-4 pb-3 empty:hidden">
          <ShowMoreButton
            remaining={showSaved ? savedList.remaining : pageList.remaining}
            onClick={showSaved ? savedList.showMore : pageList.showMore}
          />
        </div>
      </section>

      {total > 0 && !showSaved && (
        <div className="text-right">
          <Popconfirm
            title={`Gỡ cả ${total} Fanpage khỏi Via này?`}
            description="Muốn có lại thì phải quét lại từ đầu."
            onConfirm={onClearPages}
            okText="Gỡ tất cả"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
          >
            <Button type="text" danger size="small">Gỡ tất cả Fanpage</Button>
          </Popconfirm>
        </div>
      )}

      <Modal
        open={adding}
        title="Thêm Fanpage thủ công"
        okText="Thêm vào Via"
        cancelText="Hủy"
        onOk={handleAdd}
        onCancel={() => setAdding(false)}
      >
        <p className="mt-0 text-[13px] text-slate-400">
          Mỗi dòng một Fanpage: dán link, hoặc ID kèm tên theo dạng <code>ID | Tên Page</code>.
        </p>
        <Input.TextArea
          rows={6}
          value={addText}
          onChange={(e) => setAddText(e.target.value)}
          placeholder={'61586984840264 | Page Mèo Của Tôi\nhttps://www.facebook.com/10009876543210'}
        />
      </Modal>

      <Modal
        open={exporting}
        title={`Xuất ID (${exportLines.length} Page)`}
        okText="Sao chép tất cả"
        cancelText="Đóng"
        onOk={() => copy(exportLines.join('\n'), `Đã sao chép ${exportLines.length} dòng`)}
        onCancel={() => setExporting(false)}
      >
        <Input.TextArea rows={12} readOnly value={exportLines.join('\n')} />
      </Modal>
    </div>
  );
};

export default FanpageView;
