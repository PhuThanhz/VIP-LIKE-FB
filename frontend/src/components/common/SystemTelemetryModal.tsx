import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';

/** Only the fields shown here; /api/system/observability returns more */
interface Metrics {
  uptimeSeconds: number;
  latency: { global: { p50: number; p95: number } };
  systemMemory: { rssMB: number };
  cpu?: { usagePercent: number };
  queueDepth?: { queued: number; running: number };
  workerHealth?: { consecutiveFailures: number };
  database: { status: string; pingMs: number | null };
  browserPool?: { browsers: number };
}

interface SystemTelemetryModalProps {
  open: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
}

const uptime = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h >= 24 ? `${Math.floor(h / 24)} ngày ${h % 24} giờ` : h > 0 ? `${h} giờ ${m} phút` : `${m} phút`;
};

export const SystemTelemetryModal: React.FC<SystemTelemetryModalProps> = ({ open, onClose, apiBaseUrl = '' }) => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [failed, setFailed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch(`${apiBaseUrl}/api/system/observability`, { signal: controller.signal });
      const data = await res.json();
      if (!data.success || !data.metrics) throw new Error('no metrics');
      setMetrics(data.metrics);
      setFailed(false);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!open) return;
    load();
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [open, load]);
  useVisibleInterval(load, open ? 3000 : null);

  const rows: { label: string; value: string; warn?: boolean }[] = metrics
    ? [
        { label: 'Cơ sở dữ liệu', value: metrics.database.pingMs === null ? 'Mất kết nối' : `Tốt · ${metrics.database.pingMs} ms`, warn: metrics.database.pingMs === null },
        { label: 'Tốc độ phản hồi', value: `${metrics.latency.global.p50} ms`, warn: metrics.latency.global.p95 > 2000 },
        { label: 'CPU', value: metrics.cpu ? `${Math.round(metrics.cpu.usagePercent)}%` : '—', warn: (metrics.cpu?.usagePercent || 0) > 85 },
        { label: 'RAM app đang dùng', value: `${Math.round(metrics.systemMemory.rssMB)} MB` },
        { label: 'Hàng đợi', value: `${metrics.queueDepth?.running || 0} đang chạy · ${metrics.queueDepth?.queued || 0} chờ` },
        { label: 'Trình duyệt đang mở', value: String(metrics.browserPool?.browsers ?? 0) },
        { label: 'Đã chạy liên tục', value: uptime(metrics.uptimeSeconds) },
      ]
    : [];
  const errors = metrics?.workerHealth?.consecutiveFailures || 0;
  const good = !failed && !rows.some((r) => r.warn) && errors < 3;

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={460} centered title="Tình trạng app">
      {!metrics ? (
        <div className="py-10 text-center text-sm text-slate-400">{failed ? 'Không kết nối được máy chủ của app' : 'Đang tải…'}</div>
      ) : (
        <>
          <div className={`flex items-center gap-3 rounded-2xl px-4 py-3.5 text-[15px] font-semibold text-white ${good ? 'bg-emerald-500/20' : 'bg-amber-500/20'}`} role="status">
            <i className={`h-2.5 w-2.5 rounded-full ${good ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {failed ? 'Mất kết nối, đang thử lại' : errors >= 3 ? `${errors} bài lỗi liên tiếp` : good ? 'Mọi thứ đang ổn' : 'Có mục cần để ý'}
          </div>
          <dl className="m-0 mt-3 divide-y divide-white/10">
            {rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-4 py-3 text-sm">
                <dt className="text-slate-300">{r.label}</dt>
                <dd className={`m-0 text-right font-medium tabular-nums ${r.warn ? 'text-amber-300' : 'text-white'}`}>{r.value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Modal>
  );
};
