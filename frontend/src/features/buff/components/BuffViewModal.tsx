import { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Tag } from 'antd';
import { PlayCircleOutlined, StopOutlined, VideoCameraOutlined } from '@ant-design/icons';
import api from '../../../config/axios';

export interface BuffViewModalProps {
  open: boolean;
  onClose: () => void;
  initialUrl?: string;
  vias: Array<{ id: number | string; pageName?: string; viaName?: string; uid?: string }>;
}

export default function BuffViewModal({ open, onClose, initialUrl = '', vias }: BuffViewModalProps) {
  const { message } = App.useApp();
  const [targetUrl, setTargetUrl] = useState(initialUrl);
  const [targetViews, setTargetViews] = useState(20);
  const [concurrency, setConcurrency] = useState(2);
  const [watchTimeSeconds, setWatchTimeSeconds] = useState(6);
  const [viaId, setViaId] = useState<string | number | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ totalTarget: number; completed: number; failed: number; aborted?: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open && initialUrl && /reel|video|watch/i.test(initialUrl)) {
      setTargetUrl(initialUrl);
    }
  }, [open, initialUrl]);

  const handleStart = async () => {
    if (!targetUrl.trim()) {
      message.warning('Dán link Video hoặc Reels Facebook cần tăng lượt xem');
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setResult(null);
    try {
      const res = await api.post(
        '/buff-view',
        {
          targetUrl: targetUrl.trim(),
          targetViews,
          concurrency,
          watchTimeSeconds,
          viaId: viaId ?? null,
        },
        { timeout: 15 * 60 * 1000, signal: ac.signal }
      );
      if (res.data?.success && res.data.result) {
        setResult(res.data.result);
        message.success(`Đã chạy xong Buff View: ${res.data.result.completed}/${res.data.result.totalTarget} lượt xem!`);
      } else {
        message.error(res.data?.error || 'Buff View thất bại');
      }
    } catch (err: any) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') {
        message.info('Đã dừng lượt Buff View.');
      } else {
        message.error(err.response?.data?.error || err.message || 'Lỗi khi chạy Buff View');
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setRunning(false);
    }
  };

  const handleCancel = () => {
    if (running) {
      abortRef.current?.abort();
    } else {
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onCancel={handleCancel}
      footer={null}
      width={560}
      centered
      title={
        <div className="flex items-center gap-2.5 text-white">
          <div className="w-8 h-8 rounded-lg bg-cyan-600/30 border border-cyan-500/40 flex items-center justify-center text-cyan-300">
            <VideoCameraOutlined />
          </div>
          <div>
            <div className="text-sm font-bold">Buff View Video / Reels</div>
            <div className="text-[11px] font-normal text-slate-400">
              Chạy đa luồng tiết kiệm RAM, tự tắt tiếng &amp; phát video để Facebook tính lượt xem.
            </div>
          </div>
        </div>
      }
      className="dark-modal"
    >
      <div className="space-y-4 pt-3 text-xs">
        <div>
          <label className="block font-semibold text-slate-300 mb-1">Link Video / Reels Facebook</label>
          <Input
            allowClear
            disabled={running}
            placeholder="https://www.facebook.com/reel/... hoặc https://www.facebook.com/watch?v=..."
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-300 mb-1">Số lượt xem (1–500)</label>
            <InputNumber
              min={1}
              max={500}
              disabled={running}
              value={targetViews}
              onChange={(v) => setTargetViews(Number(v) || 10)}
              className="w-full"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-300 mb-1">Số luồng (1–6)</label>
            <Select
              disabled={running}
              value={concurrency}
              onChange={setConcurrency}
              className="w-full"
              options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n} luồng` }))}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-300 mb-1">Xem mỗi lượt (giây)</label>
            <InputNumber
              min={3}
              max={60}
              disabled={running}
              value={watchTimeSeconds}
              onChange={(v) => setWatchTimeSeconds(Number(v) || 6)}
              className="w-full"
              addonAfter="s"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-slate-400">Chọn nhanh:</span>
          {[10, 20, 50, 100, 200].map((n) => (
            <Button
              key={n}
              size="small"
              type={targetViews === n ? 'primary' : 'default'}
              disabled={running}
              onClick={() => setTargetViews(n)}
            >
              {n} view
            </Button>
          ))}
        </div>

        <div>
          <label className="block font-semibold text-slate-300 mb-1">Tài khoản Via (tùy chọn)</label>
          <Select
            allowClear
            disabled={running}
            value={viaId}
            onChange={setViaId}
            placeholder="Không cần Via (chế độ xem công khai)"
            className="w-full"
            options={vias.map((v) => ({
              value: v.id,
              label: `${v.pageName || v.viaName || 'Via'}${v.uid ? ` (${v.uid})` : ''}`,
            }))}
          />
        </div>

        {running && (
          <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/30 text-cyan-200">
            Đang mở video bằng Playwright ({concurrency} luồng, {watchTimeSeconds}s/view) để đạt {targetViews} lượt xem...
          </div>
        )}

        {result && (
          <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between">
            <span className="text-emerald-200 font-semibold">
              Kết quả: {result.completed}/{result.totalTarget} lượt xem thành công
            </span>
            {result.failed > 0 && <Tag color="warning">Lỗi: {result.failed}</Tag>}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          {running ? (
            <Button danger icon={<StopOutlined />} onClick={() => abortRef.current?.abort()}>
              Dừng lại
            </Button>
          ) : (
            <Button onClick={onClose}>Đóng</Button>
          )}
          <Button type="primary" icon={<PlayCircleOutlined />} loading={running} onClick={handleStart}>
            Bắt đầu Buff View
          </Button>
        </div>
      </div>
    </Modal>
  );
}
