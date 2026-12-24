import React, { useMemo, useState } from 'react';
import { Input, Pagination } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { countOutcomes, outcomeLabel, type Outcome } from '../runCounts';
import { cleanPageName } from '../utils';

export interface PageResultRow extends Outcome {
  pageId?: string;
  pageName?: string;
  comment?: string;
  time?: string;
}

type Group = 'success' | 'alreadyLiked' | 'failed' | 'skipped' | 'other';

const GROUPS: { key: Group; label: string; cell: string }[] = [
  { key: 'success', label: 'Thành công', cell: 'bg-emerald-500' },
  { key: 'failed', label: 'Lỗi', cell: 'bg-rose-500' },
  { key: 'skipped', label: 'Bỏ qua', cell: 'bg-amber-400' },
  { key: 'alreadyLiked', label: 'Đã thích trước', cell: 'bg-blue-400' },
  { key: 'other', label: 'Khác', cell: 'bg-slate-400' },
];
const CELL = Object.fromEntries(GROUPS.map((g) => [g.key, g.cell])) as Record<Group, string>;
const PAGE_SIZE = 12;
const MAX_CELLS = 1000;

const groupOf = (row: Outcome): Group => {
  const c = countOutcomes([row]);
  if (c.success) return 'success';
  if (c.failed) return 'failed';
  if (c.skipped) return 'skipped';
  if (c.alreadyLiked) return 'alreadyLiked';
  return 'other';
};

/**
 * Per-Page results of one task, readable at 100+ Pages without a long scroll: one small cell per result,
 * outcome filters, and a two-column list split into pages. `pending` adds empty cells for Pages still to run.
 */
export const PageResults: React.FC<{ rows: PageResultRow[]; pending?: number }> = ({ rows, pending = 0 }) => {
  const [filter, setFilter] = useState<Group | 'all'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const items = useMemo(
    () =>
      rows.map((row, i) => ({
        row,
        no: i + 1,
        group: groupOf(row),
        name: cleanPageName(row.pageName || '') || row.pageId || 'Fanpage',
      })),
    [rows]
  );
  const counts = useMemo(() => {
    const c: Record<Group, number> = { success: 0, failed: 0, skipped: 0, alreadyLiked: 0, other: 0 };
    for (const it of items) c[it.group]++;
    return c;
  }, [items]);

  // A filter whose last row disappears (new run) falls back to everything
  const active = filter !== 'all' && counts[filter] === 0 ? 'all' : filter;
  const q = search.trim().toLowerCase();
  const shown = items
    .filter(
      (it) =>
        (active === 'all' || it.group === active) &&
        (!q || it.name.toLowerCase().includes(q) || (it.row.comment || '').toLowerCase().includes(q))
    )
    .reverse();
  const current = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE_SIZE)));
  const cells = items.slice(-MAX_CELLS);
  const pendingCells = Math.min(Math.max(0, Math.round(pending)), MAX_CELLS - cells.length);

  const chip = (key: Group | 'all', label: string, count: number, dot?: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={active === key}
      onClick={() => {
        setFilter(key);
        setPage(1);
      }}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs cursor-pointer transition-colors ${
        active === key ? 'bg-white/15 text-slate-100 font-medium' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
      {label}
      <span className="tabular-nums">{count}</span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-[3px]" aria-hidden="true">
        {cells.map((it) => (
          <span
            key={it.no}
            title={`${it.name} · ${outcomeLabel(it.row)}${it.group === 'success' ? '' : it.row.error || it.row.message ? ` · ${it.row.error || it.row.message}` : ''}`}
            className={`h-3 w-3 rounded-[3px] transition-opacity ${CELL[it.group]} ${
              active === 'all' || active === it.group ? '' : 'opacity-20'
            }`}
          />
        ))}
        {Array.from({ length: pendingCells }, (_, i) => (
          <span key={`p${i}`} title="Chưa chạy" className="h-3 w-3 rounded-[3px] bg-white/10" />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-0.5">
          {chip('all', 'Tất cả', items.length)}
          {GROUPS.filter((g) => counts[g.key] > 0).map((g) => chip(g.key, g.label, counts[g.key], g.cell))}
        </div>
        {items.length > PAGE_SIZE && (
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-slate-500" />}
            placeholder="Tìm Page hoặc bình luận"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-52"
          />
        )}
      </div>

      {shown.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">Không có Page nào khớp.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
          {shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(({ row, no, group, name }) => {
            const reason = group === 'success' ? '' : row.error || row.message || '';
            const note = reason || row.comment || '';
            return (
              <div key={no} className="flex items-start gap-2.5 border-b border-white/5 py-2 min-w-0">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${CELL[group]}`} title={outcomeLabel(row)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] text-slate-100" title={name}>{name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                      {row.recordedAt
                        ? new Date(row.recordedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                        : row.time || ''}
                    </span>
                  </div>
                  <div className={`truncate text-xs ${group === 'failed' ? 'text-rose-300' : 'text-slate-400'}`} title={note}>
                    {note || outcomeLabel(row)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {shown.length > PAGE_SIZE && (
        <div className="flex justify-end">
          <Pagination
            size="small"
            current={current}
            pageSize={PAGE_SIZE}
            total={shown.length}
            showSizeChanger={false}
            onChange={setPage}
          />
        </div>
      )}
    </div>
  );
};
