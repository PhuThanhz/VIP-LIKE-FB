import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RightOutlined, ArrowUpOutlined, ArrowDownOutlined, LikeFilled, CheckCircleFilled, ClockCircleFilled, IdcardFilled } from '@ant-design/icons';
import api from '../../../config/axios';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import type { QueueTask } from '../../../components/buff/BuffQueueTab';

/** Likes are blue everywhere on this page; red only means failed, gray means context */
const BLUE = '#338ced';
const RED = '#eb6263';
const GRAY = 'rgba(255, 255, 255, 0.42)';

const nf = new Intl.NumberFormat('vi-VN');
const REFRESH_MS = 60_000;

interface Day {
  dateKey: string;
  label: string;
  dayName: string;
  successLikes: number;
  alreadyLiked: number;
  failed: number;
}
interface Report {
  daily: Day[];
  posts: { successLikes: number; customerTag?: string }[];
}
interface ViaCapacity {
  uid: string;
  displayName?: string;
  viaName?: string;
  tokenStatus?: string;
  dailyCapacity?: number;
  usedActionsToday?: number;
}

export interface OverviewTabProps {
  active: boolean;
  queueItems: QueueTask[];
  overview?: { totalVias?: number; liveVias?: number; totalCachedPages?: number; vias?: ViaCapacity[] };
  onOpen: (key: string) => void;
  /** Opens today's capacity per Via, with quarantined Pages */
  onOpenCapacity: () => void;
}

const sum = (days: Day[], key: 'successLikes' | 'alreadyLiked' | 'failed') => days.reduce((s, d) => s + (d[key] || 0), 0);
const successRate = (days: Day[]) => {
  const ok = sum(days, 'successLikes');
  const tried = ok + sum(days, 'failed');
  return tried > 0 ? (ok / tried) * 100 : null;
};
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

const Card: React.FC<{ title: string; onMore?: () => void; className?: string; children: React.ReactNode }> = ({
  title,
  onMore,
  className = '',
  children,
}) => (
  <section className={`app-surface flex min-w-0 flex-col p-5 ${className}`}>
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="m-0 text-[15px] font-semibold text-white">{title}</h2>
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          aria-label={`Xem ${title}`}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[11px] text-white hover:bg-white/20 cursor-pointer"
        >
          <RightOutlined />
        </button>
      )}
    </div>
    {children}
  </section>
);

const Stat: React.FC<{ icon: React.ReactNode; tint: string; label: string; value: string; unit?: string; note: React.ReactNode; onClick: () => void }> = ({
  icon,
  tint,
  label,
  value,
  unit,
  note,
  onClick,
}) => (
  <button type="button" onClick={onClick} className="app-surface flex flex-col p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer">
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-slate-300">{label}</span>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl text-base text-white shadow-inner" style={{ background: tint }} aria-hidden>
        {icon}
      </span>
    </div>
    <div className="mt-1 text-[36px] font-semibold leading-none tracking-tight text-white">
      {value}
      {unit && <span className="ml-1 text-lg font-medium text-slate-400">{unit}</span>}
    </div>
    <div className="mt-3 h-5 text-[13px] text-slate-400">{note}</div>
  </button>
);

const Delta: React.FC<{ value: number | null; unit: string }> = ({ value, unit }) => {
  if (value === null || !Number.isFinite(value)) return <>7 ngày qua</>;
  const text = Math.abs(value).toFixed(unit === '%' ? 0 : 1).replace('.', ',');
  if (Number(text.replace(',', '.')) === 0) return <>Bằng tuần trước</>;
  const up = value > 0;
  return (
    <span title="Không tính hôm nay vì chưa hết ngày">
      <span className={`mr-1 font-medium ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
        {up ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {text}
        {unit}
      </span>
      so với tuần trước
    </span>
  );
};

/** Round top of the axis: 1/2/2.5/5 x 10^n split into 4 even steps */
const niceStep = (max: number) => {
  const raw = Math.max(1, max / 4);
  const pow = 10 ** Math.floor(Math.log10(raw));
  return Math.max(1, [1, 2, 2.5, 3, 4, 5, 10].map((m) => m * pow).find((s) => s >= raw && Number.isInteger(s)) || 10 * pow);
};

const LikesChart: React.FC<{ days: Day[]; previous: Day[] }> = ({ days, previous }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const H = 260;
  const left = 44;
  const right = 18;
  const top = 14;
  const bottom = 30;
  const step = niceStep(Math.max(...days.map((d) => d.successLikes), ...previous.map((d) => d.successLikes), 4));
  const x = (i: number) => left + (i * Math.max(0, width - left - right)) / Math.max(1, days.length - 1);
  const y = (v: number) => H - bottom - (v / (step * 4)) * (H - top - bottom);
  // Monotone curve: smooth, and never dips below or above the real values
  const line = (list: Day[]) => {
    const p = list.map((d, i) => [x(i), y(d.successLikes)]);
    if (p.length < 2) return '';
    const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0] || 1));
    const tangent = p.map((_, i) => {
      if (i === 0) return slope[0];
      if (i === p.length - 1) return slope[i - 1];
      const [a, b] = [slope[i - 1], slope[i]];
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    });
    return p.slice(1).reduce((path, q, i) => {
      const third = (q[0] - p[i][0]) / 3;
      return `${path}C${p[i][0] + third},${p[i][1] + tangent[i] * third} ${q[0] - third},${q[1] - tangent[i + 1] * third} ${q[0]},${q[1]}`;
    }, `M${p[0][0]},${p[0][1]}`);
  };
  const pick = (clientX: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || width <= 0) return;
    const ratio = (clientX - box.left - left) / Math.max(1, width - left - right);
    setHover(Math.min(days.length - 1, Math.max(0, Math.round(ratio * (days.length - 1)))));
  };
  const last = days.length - 1;
  const at = hover ?? last;

  return (
    <div>
      <div className="mb-2 flex gap-5 text-[13px] text-slate-300">
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 rounded" style={{ background: BLUE }} />7 ngày qua</span>
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 rounded" style={{ background: GRAY }} />Tuần trước</span>
      </div>
      <div
        ref={boxRef}
        className="relative rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        tabIndex={0}
        role="img"
        aria-label={`Like mỗi ngày: ${days.map((d) => `${d.label} ${nf.format(d.successLikes)}`).join(', ')}`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setHover(Math.max(0, at - 1));
          if (e.key === 'ArrowRight') setHover(Math.min(last, at + 1));
        }}
      >
        <svg width="100%" height={H} className="block" aria-hidden>
          <defs>
            <linearGradient id="ov-likes" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={BLUE} stopOpacity="0.34" />
              <stop offset="1" stopColor={BLUE} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1={left} x2={Math.max(left, width - right)} y1={y(i * step)} y2={y(i * step)} stroke="rgba(255,255,255,0.09)" />
              <text x={left - 10} y={y(i * step) + 4} textAnchor="end" fontSize="12" fill="rgba(240,240,245,0.7)" className="tabular-nums">
                {nf.format(i * step)}
              </text>
            </g>
          ))}
          {width > 0 && (
            <>
              <path d={`${line(days)}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#ov-likes)" />
              <path d={line(previous)} fill="none" stroke={GRAY} strokeWidth="2" strokeLinecap="round" />
              {/* Today is not over yet, so the stretch leading to it is dashed */}
              <clipPath id="ov-done"><rect x="0" y="0" width={x(last - 1)} height={H} /></clipPath>
              <clipPath id="ov-today"><rect x={x(last - 1)} y="0" width={Math.max(0, width - x(last - 1))} height={H} /></clipPath>
              <path d={line(days)} fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" clipPath="url(#ov-done)" />
              <path d={line(days)} fill="none" stroke={BLUE} strokeWidth="2.5" strokeDasharray="5 6" clipPath="url(#ov-today)" />
              {hover !== null && <line x1={x(at)} x2={x(at)} y1={top} y2={y(0)} stroke="rgba(255,255,255,0.35)" />}
              {hover !== null && previous[at] && <circle cx={x(at)} cy={y(previous[at].successLikes)} r="4" fill="#b9bccb" stroke="#24283e" strokeWidth="2" />}
              <circle cx={x(at)} cy={y(days[at].successLikes)} r="5.5" fill={BLUE} stroke="#fff" strokeWidth="2" />
              {days.map((d, i) => (
                <text key={d.dateKey} x={x(i)} y={H - 8} textAnchor={i === last ? 'end' : 'middle'} dx={i === last ? 14 : 0} fontSize="12" fill={i === at ? '#fff' : 'rgba(240,240,245,0.7)'}>
                  {i === last ? 'Hôm nay' : d.label}
                </text>
              ))}
            </>
          )}
        </svg>
        {hover !== null && (
          <div
            className="glass-float pointer-events-none absolute top-1 z-10 w-40 rounded-xl px-3 py-2 text-[13px]"
            style={{ left: Math.min(Math.max(0, x(at) + (at > last / 2 ? -172 : 12)), Math.max(0, width - 160)) }}
          >
            <div className="mb-1 text-slate-300">{days[at].dayName} {days[at].label}</div>
            <div className="flex items-center gap-2"><i className="h-0.5 w-3 rounded" style={{ background: BLUE }} /><b className="text-white">{nf.format(days[at].successLikes)}</b> like</div>
            {previous[at] && (
              <div className="flex items-center gap-2 text-slate-300"><i className="h-0.5 w-3 rounded" style={{ background: GRAY }} /><b>{nf.format(previous[at].successLikes)}</b> tuần trước</div>
            )}
            {days[at].failed > 0 && <div className="text-slate-300">{nf.format(days[at].failed)} lỗi</div>}
          </div>
        )}
      </div>
    </div>
  );
};

const ResultRing: React.FC<{ days: Day[] }> = ({ days }) => {
  const parts = [
    { label: 'Thành công', value: sum(days, 'successLikes'), color: BLUE },
    { label: 'Đã thích trước', value: sum(days, 'alreadyLiked'), color: 'rgba(255, 255, 255, 0.42)' },
    { label: 'Lỗi', value: sum(days, 'failed'), color: RED },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const [focus, setFocus] = useState<number | null>(null);
  const shown = focus === null ? null : parts[focus];
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;

  return (
    <div className="flex flex-1 flex-col justify-between gap-5">
      <div className="relative mx-auto h-[180px] w-[180px]">
        <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.label} ${nf.format(p.value)}`).join(', ')}>
          <circle cx="90" cy="90" r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="16" />
          {total > 0 && parts.map((p, i) => {
            const length = (p.value / total) * C;
            const start = offset;
            offset += length;
            if (p.value === 0) return null;
            return (
              <circle
                key={p.label}
                cx="90"
                cy="90"
                r={R}
                fill="none"
                stroke={p.color}
                strokeWidth={focus === i ? 20 : 16}
                strokeDasharray={`${Math.max(1.5, length - 2)} ${C}`}
                strokeDashoffset={-start}
                className="transition-[stroke-width] duration-150"
                onPointerEnter={() => setFocus(i)}
                onPointerLeave={() => setFocus(null)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[30px] font-semibold leading-none text-white">{shown && total > 0 ? `${((shown.value / total) * 100).toFixed(1).replace('.', ',')}%` : nf.format(total)}</span>
          <span className="mt-1.5 text-xs text-slate-300">{shown ? shown.label : 'lượt'}</span>
        </div>
      </div>
      <ul className="m-0 list-none space-y-2 p-0 text-sm">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2.5" onPointerEnter={() => setFocus(i)} onPointerLeave={() => setFocus(null)}>
            <i className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
            <span className="text-slate-300">{p.label}</span>
            <span className="ml-auto font-medium tabular-nums text-white">{nf.format(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Ranked rows: name, bar, value */
const BarList: React.FC<{ rows: { key: string; name: string; share: number; value: string; title?: string }[]; empty: string }> = ({ rows, empty }) =>
  rows.length === 0 ? (
    <div className="flex flex-1 items-center justify-center py-8 text-sm text-slate-400">{empty}</div>
  ) : (
    <ul className="m-0 list-none space-y-3.5 p-0">
      {rows.map((r) => (
        <li key={r.key} title={r.title}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-slate-200">{r.name}</span>
            <span className="shrink-0 font-medium tabular-nums text-white">{r.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: 'rgba(51, 140, 237, 0.2)' }}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(r.share > 0 ? 1.5 : 0, Math.min(100, r.share * 100))}%`, background: `linear-gradient(90deg, #2b7bd6, #58a6ff)` }} />
          </div>
        </li>
      ))}
    </ul>
  );

const OverviewTab: React.FC<OverviewTabProps> = ({ active, queueItems, overview, onOpen, onOpenCapacity }) => {
  const [weeks, setWeeks] = useState<Report[] | null>(null);
  const [failed, setFailed] = useState(false);

  // 7 days + the 7 before them always fit in three calendar weeks
  const load = useCallback(async () => {
    try {
      const res = await Promise.all([-2, -1, 0].map((weekOffset) => api.get('/buff-reports/weekly', { params: { weekOffset } })));
      setWeeks(res.map((r) => r.data));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (active) load();
  }, [active, load]);
  useVisibleInterval(() => {
    if (active) load();
  }, REFRESH_MS);

  const { days, previous, customers } = useMemo(() => {
    const today = vnToday();
    const past = (weeks || []).flatMap((w) => w.daily || []).filter((d) => d.dateKey <= today);
    const byCustomer = new Map<string, number>();
    for (const p of weeks?.[2]?.posts || []) {
      if (p.customerTag) byCustomer.set(p.customerTag, (byCustomer.get(p.customerTag) || 0) + p.successLikes);
    }
    return {
      days: past.slice(-7),
      previous: past.slice(-14, -7),
      customers: [...byCustomer].sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [weeks]);

  const likes = sum(days, 'successLikes');
  // Today is still running: compare finished days only
  const likesDone = sum(days.slice(0, -1), 'successLikes');
  const likesBefore = sum(previous.slice(0, -1), 'successLikes');
  const rate = successRate(days);
  const rateDone = successRate(days.slice(0, -1));
  const rateBefore = successRate(previous.slice(0, -1));
  const running = queueItems.filter((t) => t.status === 'RUNNING');
  const waiting = queueItems.filter((t) => t.status === 'QUEUED');
  const totalVias = overview?.totalVias || 0;
  const liveVias = overview?.liveVias || 0;
  const vias = (overview?.vias || [])
    .filter((v) => (v.dailyCapacity || 0) > 0 && v.tokenStatus !== 'EXPIRED' && v.tokenStatus !== 'CHECKPOINT')
    .sort((a, b) => (b.dailyCapacity || 0) - (a.dailyCapacity || 0))
    .slice(0, 5);
  const upNext = [...running, ...waiting].slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat
          icon={<LikeFilled />}
          tint="linear-gradient(160deg, #55a5ff, #1668e3)"
          label="Like 7 ngày"
          value={weeks ? nf.format(likes) : '—'}
          note={<Delta value={likesBefore > 0 ? ((likesDone - likesBefore) / likesBefore) * 100 : null} unit="%" />}
          onClick={() => onOpen('buff-history')}
        />
        <Stat
          icon={<CheckCircleFilled />}
          tint="linear-gradient(160deg, #4fd68b, #18985a)"
          label="Thành công"
          value={rate === null ? '—' : rate.toFixed(1).replace('.', ',')}
          unit={rate === null ? undefined : '%'}
          note={<Delta value={rateDone !== null && rateBefore !== null ? rateDone - rateBefore : null} unit=" điểm" />}
          onClick={() => onOpen('buff-history')}
        />
        <Stat
          icon={<ClockCircleFilled />}
          tint="linear-gradient(160deg, #ffc05a, #e08416)"
          label="Bài đang chờ"
          value={nf.format(waiting.length)}
          note={running.length > 0 ? `${running.length} bài đang chạy` : 'Không có bài đang chạy'}
          onClick={() => onOpen('buff-queue')}
        />
        <Stat
          icon={<IdcardFilled />}
          tint="linear-gradient(160deg, #a98bff, #6a46e0)"
          label="Via hoạt động"
          value={overview ? nf.format(liveVias) : '—'}
          unit={overview ? `/ ${nf.format(totalVias)}` : undefined}
          note={`${nf.format(overview?.totalCachedPages || 0)} Page`}
          onClick={() => onOpen('via-management')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Like mỗi ngày" className="xl:col-span-2" onMore={() => onOpen('buff-history')}>
          {days.length > 1 ? (
            <LikesChart days={days} previous={previous} />
          ) : (
            <div className="flex h-[260px] items-center justify-center text-sm text-slate-400">{failed ? 'Chưa tải được số liệu' : 'Đang tải…'}</div>
          )}
        </Card>
        <Card title="Kết quả 7 ngày">
          <ResultRing days={days} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card title="Đang chạy & sắp tới" onMore={() => onOpen('buff-queue')}>
          {upNext.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-sm text-slate-400">Hàng đợi trống</div>
          ) : (
            <ul className="m-0 list-none space-y-3.5 p-0">
              {upNext.map((t) => {
                const done = t.progress?.done || 0;
                const total = t.progress?.total || 0;
                return (
                  <li key={t.id} className="flex items-center gap-3 text-sm">
                    <i className={`h-2 w-2 shrink-0 rounded-full ${t.status === 'RUNNING' ? 'bg-emerald-400' : 'bg-white/40'}`} />
                    <span className="min-w-0 flex-1 truncate text-slate-200" title={t.targetUrl}>
                      {t.customerTag || t.targetUrl.replace(/^https?:\/\/(www\.)?facebook\.com\//, '')}
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-300">
                      {t.status === 'RUNNING' && total > 0 ? `${done}/${total}` : t.targetLikes === 'ALL' ? 'Tất cả' : `${t.targetLikes || 30} like`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Lượt đã dùng hôm nay" onMore={onOpenCapacity}>
          <BarList
            empty="Chưa có Via"
            rows={vias.map((v) => {
              const share = (v.usedActionsToday || 0) / (v.dailyCapacity || 1);
              return {
                key: v.uid,
                name: v.displayName || v.viaName || v.uid,
                share,
                value: `${Math.round(share * 100)}%`,
                title: `${nf.format(v.usedActionsToday || 0)} / ${nf.format(v.dailyCapacity || 0)} lượt`,
              };
            })}
          />
        </Card>
        <Card title="Khách hàng tuần này" onMore={() => onOpen('buff-history')} className="lg:col-span-2 xl:col-span-1">
          <BarList
            empty="Chưa có khách hàng"
            rows={customers.map(([name, value]) => ({ key: name, name, share: value / customers[0][1], value: nf.format(value) }))}
          />
        </Card>
      </div>
    </div>
  );
};

export default OverviewTab;
