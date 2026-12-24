import { useMemo } from 'react';
import { App, Button, Modal } from 'antd';
import { CopyOutlined, ExportOutlined } from '@ant-design/icons';
import type { BuffLogEntry } from '../types';
import { REACTIONS } from '../constants';
import { RunBreakdown } from './RunBreakdown';
import { PageResults } from './PageResults';
import { getLogCounts } from '../utils';

export interface LogDetailModalProps {
  log: BuffLogEntry | null;
  onClose: () => void;
  onReuse: (log: BuffLogEntry) => void;
}

export default function LogDetailModal({ log, onClose, onReuse }: LogDetailModalProps) {
  const { message } = App.useApp();
  const rows = useMemo(() => (log?.details || []).map((d) => ({ ...d, comment: d.commentText })), [log]);
  if (!log) return null;

  const counts = getLogCounts(log);
  const reaction = REACTIONS.find((r) => r.key === log.reactionType) || REACTIONS[0];

  return (
    <Modal
      open
      onCancel={onClose}
      width={760}
      centered
      title="Chi tiết bài"
      footer={
        <Button type="primary" onClick={() => onReuse(log)}>
          Chạy thêm bài này
        </Button>
      }
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm text-white" title={log.targetUrl}>{log.targetUrl}</span>
        <Button
          type="text"
          size="small"
          icon={<CopyOutlined />}
          onClick={() => {
            navigator.clipboard.writeText(log.targetUrl);
            message.success('Đã sao chép link');
          }}
        >
          Sao chép
        </Button>
        <Button type="text" size="small" icon={<ExportOutlined />} onClick={() => window.open(log.targetUrl, '_blank')}>
          Mở bài
        </Button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-300">
        <span className="font-semibold text-white">{counts.success}/{counts.total} like</span>
        <span>{reaction.emoji} {reaction.label}</span>
        <span>{new Date(log.createdAt).toLocaleString('vi-VN')}</span>
        {log.accountName && <span>{log.accountName}</span>}
      </div>
      <div className="mt-5">
        {new Set(rows.map((d) => d.runStartedAt || '')).size > 1 && <RunBreakdown rows={log.details} />}
        {rows.length > 0 ? <PageResults key={log.id} rows={rows} /> : <div className="py-8 text-center text-sm text-slate-400">Bài này không có chi tiết từng Page</div>}
      </div>
    </Modal>
  );
}
