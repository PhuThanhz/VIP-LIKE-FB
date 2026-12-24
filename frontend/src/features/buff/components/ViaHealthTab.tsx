import React, { useMemo, useState } from 'react';
import { Button, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';

interface ViaRow {
  uid: string;
  displayName?: string;
  viaName?: string;
  tokenStatus?: string;
  sessionWarning?: string;
  lastCheckedAt?: string | null;
  usablePages?: number;
  quarantinedPages?: number;
  dailyCapacity?: number;
  usedActionsToday?: number;
  recentTried?: number;
  recentSuccess?: number;
}
type Level = 'bad' | 'warn' | 'ok';
interface HealthRow extends ViaRow {
  name: string;
  level: Level;
  reason: string;
  rate: number | null;
  used: number;
}

const LEVELS: Record<Level, { label: string; dot: string; text: string }> = {
  bad: { label: 'Cần đăng nhập lại', dot: 'bg-rose-400', text: 'text-rose-300' },
  warn: { label: 'Cần để ý', dot: 'bg-amber-400', text: 'text-amber-300' },
  ok: { label: 'Đang ổn', dot: 'bg-emerald-400', text: 'text-emerald-300' },
};
const ORDER: Level[] = ['bad', 'warn', 'ok'];
/** Below this many tries the success rate says nothing yet */
const MIN_TRIES = 20;

function assess(via: ViaRow): HealthRow {
  const status = via.sessionWarning || via.tokenStatus || 'OK';
  const tried = via.recentTried || 0;
  const rate = tried >= MIN_TRIES ? ((via.recentSuccess || 0) / tried) * 100 : null;
  const used = via.dailyCapacity ? (via.usedActionsToday || 0) / via.dailyCapacity : 0;
  const base = { ...via, name: via.displayName || via.viaName || via.uid, rate, used };

  if (status === 'CHECKPOINT') return { ...base, level: 'bad', reason: 'Facebook đòi xác minh' };
  if (status === 'EXPIRED') return { ...base, level: 'bad', reason: 'Hết cookie' };
  if (status !== 'OK') return { ...base, level: 'bad', reason: 'Chưa có cookie' };
  if (rate !== null && rate < 80) return { ...base, level: 'warn', reason: 'Lỗi nhiều 7 ngày qua' };
  if (via.quarantinedPages) return { ...base, level: 'warn', reason: `${via.quarantinedPages} Page lỗi` };
  if (used >= 0.9) return { ...base, level: 'warn', reason: 'Sắp hết lượt hôm nay' };
  return { ...base, level: 'ok', reason: 'Đang ổn' };
}

const ago = (date?: string | null) => {
  if (!date || !dayjs(date).isValid()) return 'Chưa kiểm tra';
  const minutes = Math.max(0, dayjs().diff(dayjs(date), 'minute'));
  if (minutes < 1) return 'Vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  return `${Math.floor(minutes / 1440)} ngày trước`;
};

export interface ViaHealthTabProps {
  vias?: ViaRow[];
  /** Vias the overview leaves out because they have no cookie */
  deadVias: ViaRow[];
  loading: boolean;
  onUpdateCookie: (uid: string) => void;
}

const ViaHealthTab: React.FC<ViaHealthTabProps> = ({ vias, deadVias, loading, onUpdateCookie }) => {
  const [filter, setFilter] = useState<Level | null>(null);
  const rows = useMemo(() => {
    const known = new Set((vias || []).map((v) => String(v.uid)));
    return [...(vias || []), ...deadVias.filter((v) => !known.has(String(v.uid)))]
      .map(assess)
      .sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level) || (a.rate ?? 101) - (b.rate ?? 101));
  }, [vias, deadVias]);
  const count = (level: Level) => rows.filter((r) => r.level === level).length;

  const columns: ColumnsType<HealthRow> = [
    {
      title: 'Via',
      key: 'via',
      render: (_, r) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-white">{r.name}</div>
          <div className="text-xs tabular-nums text-slate-400">{r.uid}</div>
        </div>
      ),
    },
    {
      title: 'Tình trạng',
      key: 'level',
      render: (_, r) => (
        <span className={`inline-flex items-center gap-2 text-sm ${LEVELS[r.level].text}`}>
          <i className={`h-2 w-2 shrink-0 rounded-full ${LEVELS[r.level].dot}`} />
          {r.reason}
        </span>
      ),
    },
    {
      title: 'Thành công 7 ngày',
      key: 'rate',
      width: 160,
      render: (_, r) =>
        r.rate === null ? <span className="text-slate-400">Chưa đủ số liệu</span> : (
          <span className="tabular-nums text-white" title={`${r.recentSuccess}/${r.recentTried} lượt`}>{r.rate.toFixed(0)}%</span>
        ),
    },
    {
      title: 'Lượt hôm nay',
      key: 'used',
      width: 190,
      render: (_, r) =>
        r.level === 'bad' || !r.dailyCapacity ? <span className="text-slate-400">—</span> : (
          <div className="flex items-center gap-3" title={`${r.usedActionsToday || 0}/${r.dailyCapacity} lượt`}>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full rounded-full ${r.used >= 0.9 ? 'bg-amber-400' : 'bg-[#338ced]'}`} style={{ width: `${Math.min(100, r.used * 100)}%` }} />
            </div>
            <span className="w-9 text-right text-xs tabular-nums text-slate-300">{Math.round(r.used * 100)}%</span>
          </div>
        ),
    },
    { title: 'Kiểm tra', key: 'checked', width: 140, render: (_, r) => <span className="text-sm text-slate-300">{ago(r.lastCheckedAt)}</span> },
    {
      title: '',
      key: 'action',
      width: 150,
      align: 'right',
      render: (_, r) => (r.level === 'bad' ? <Button size="small" type="primary" onClick={() => onUpdateCookie(r.uid)}>Cập nhật cookie</Button> : null),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        {ORDER.map((level) => (
          <button
            key={level}
            type="button"
            aria-pressed={filter === level}
            onClick={() => setFilter((f) => (f === level ? null : level))}
            className={`app-surface cursor-pointer p-5 text-left ${filter === level ? 'ring-2 ring-white/60' : ''}`}
          >
            <span className="flex items-center gap-2 text-sm text-slate-300">
              <i className={`h-2 w-2 rounded-full ${LEVELS[level].dot}`} />
              {LEVELS[level].label}
            </span>
            <span className="mt-2 block text-[34px] font-semibold leading-none text-white">{loading ? '—' : count(level)}</span>
          </button>
        ))}
      </div>
      <div className="app-surface overflow-hidden p-4">
        <Table
          rowKey="uid"
          size="middle"
          columns={columns}
          dataSource={filter ? rows.filter((r) => r.level === filter) : rows}
          loading={loading}
          pagination={rows.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
          scroll={{ x: 860 }}
          locale={{ emptyText: <div className="py-8 text-sm text-slate-400">{filter ? 'Không có Via nào' : 'Chưa có Via nào'}</div> }}
        />
      </div>
    </div>
  );
};

export default ViaHealthTab;
