import { RunBreakdown } from '../../features/buff/components/RunBreakdown';
import { PageResults } from '../../features/buff/components/PageResults';
import React, { useState, useMemo, useEffect } from 'react';
import axios from 'axios';
import {
  Row,
  Col,
  Button,
  Tag,
  Progress,
  Modal,
  Input,
  InputNumber,
  Select,
  Segmented,
  App,
  Dropdown,
} from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import {
  ThunderboltOutlined,
  DeleteOutlined,
  ReloadOutlined,
  PlusOutlined,
  ExportOutlined,
  SearchOutlined,
  LoadingOutlined,
  CopyOutlined,
  StopOutlined,
  UnorderedListOutlined,
  HistoryOutlined,
  MoreOutlined,
} from '@ant-design/icons';

const { TextArea } = Input;

export interface PageDetailItem {
  runStartedAt?: string;
  recordedAt?: string;
  message?: string;
  pageId?: string;
  pageName?: string;
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'SKIPPED' | string;
  reaction?: string;
  comment?: string;
  error?: string | null;
  time?: string;
}

/** 75 -> "1p 15s", 3700 -> "1g 1p" */
export const formatDuration = (totalSec: number): string => {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}p ${sec % 60}s`;
  return `${Math.floor(m / 60)}g ${m % 60}p`;
};

/** Elapsed time and estimated time left (based on the running post's average speed) */
const getRunTiming = (task: { startedAt?: string; progress?: { done: number; total: number } }, now: number) => {
  const started = task.startedAt ? new Date(task.startedAt).getTime() : 0;
  if (!started) return null;
  const elapsed = Math.max(0, (now - started) / 1000);
  const done = task.progress?.done || 0;
  const total = task.progress?.total || 0;
  const remaining = done > 0 && total > done ? (elapsed / done) * (total - done) : null;
  return { elapsed, remaining };
};

export interface QueueTask {
  runStartedAt?: string;
  id: string;
  targetUrl: string;
  normalizedUrl?: string;
  source?: string;
  monitorName?: string;
  customerTag?: string;
  priority?: string;
  topic?: string;
  targetLikes?: number | 'ALL';
  reactionType?: string;
  enableLike?: boolean;
  enableComment?: boolean;
  enableShare?: boolean;
  comments?: string[];
  delayMinutes?: number;
  speedMode?: string;
  cookieString?: string;
  viaName?: string;
  addedAt?: string;
  runAfter?: string;
  startedAt?: string;
  finishedAt?: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'DEAD_LETTER' | 'NEEDS_REVIEW' | 'STOPPED' | 'CANCELLED';
  savedAt?: string;
  progressLikes?: number;
  progress_likes?: number;
  progress?: {
    done: number;
    total: number;
    success?: number;
  };
  result?: {
    total: number;
    success: number;
    failed: number;
    durationSec?: number;
    message?: string;
    note?: string;
  };
  pageDetails?: PageDetailItem[];
  error?: string | null;
  attempts?: number;
  stopRequested?: boolean;
}

export interface BuffQueueTabProps {
  workerBaseUrl: string;
  queueItems: QueueTask[];
  fbAccounts?: any[];
  scannedPages?: any[];
  onRefresh: () => void;
  onRunNow: (id: string) => Promise<void> | void;
  onRetry: (id: string) => Promise<void> | void;
  onStop?: (id: string) => Promise<void> | void;
  onRemove: (id: string) => Promise<void> | void;
  onClearCompleted: () => Promise<void> | void;
  onClearAll?: () => Promise<void> | void;
  onEmergencyStop?: () => Promise<void> | void;
  /** Open the New tab in "Add to queue" mode */
  onCreateNew?: () => void;
  onResume?: () => Promise<void> | void;
  isEmergencyStopped?: boolean;
  quietHoursStatus?: { enabled: boolean; active: boolean; start: string; end: string; resumeAt: string | null };
  totalAvailablePages?: number;
  maxParallelTasks?: number;
  onViewHistory?: (targetUrl?: string) => void;
}

function reviewSuccess(task: QueueTask) {
  // Match queueSuccessCount: explicit results (even zero) take precedence over legacy counters.
  if (task.progress?.success == null && task.result?.success == null && !task.pageDetails?.length) {
    return Math.max(0, Number(task.progressLikes) || 0, Number(task.progress_likes) || 0);
  }
  return Math.max(Number(task.progress?.success) || 0, Number(task.result?.success) || 0,
    task.pageDetails?.filter(row => row.status === 'SUCCESS').length || 0);
}

const isHunterTask = (task: QueueTask) => String(task.source || '').startsWith('POST_HUNTER');
const PRIORITY_WEIGHT: Record<string, number> = { HIGH: 3, NORMAL: 2, LOW: 1 };
/** Same order as the backend worker: posts added by hand before automatic ones, then by priority */
const compareRunOrder = (a: QueueTask, b: QueueTask) => {
  const auto = (t: QueueTask) => Number(isHunterTask(t) || t.source === 'AUTO_OWN_POST');
  const weight = (t: QueueTask) => PRIORITY_WEIGHT[t.priority || ''] || 2;
  return auto(a) - auto(b) || weight(b) - weight(a);
};

function canResumeReview(task: QueueTask) {
  return task.source !== 'LIVE_SNAPSHOT' &&
    (task.targetLikes === 'ALL' || reviewSuccess(task) < (Number(task.targetLikes) || 30));
}

type FilterStatus = 'ALL' | 'RUNNING' | 'QUEUED' | 'ATTENTION' | 'COMPLETED';

export const REACTION_CONFIG: Record<
  string,
  { label: string; emoji: string; color: string; desc: string }
> = {
  RANDOM_POSITIVE: {
    label: 'Tự nhiên (Like + Love + Care)',
    emoji: '✨',
    color: 'cyan',
    desc: 'Hệ thống xoay vòng Like, Love và Care tự nhiên nhất có thể',
  },
  LIKE: { label: 'Like', emoji: '👍', color: 'blue', desc: '100% nút Like' },
  LOVE: { label: 'Love', emoji: '❤️', color: 'rose', desc: '100% tim đỏ' },
  CARE: { label: 'Care', emoji: '🥰', color: 'amber', desc: '100% tim ôm' },
  HAHA: { label: 'Haha', emoji: '😆', color: 'gold', desc: '100% cười' },
  WOW: { label: 'Wow', emoji: '😮', color: 'purple', desc: '100% ngạc nhiên' },
  SAD: { label: 'Sad', emoji: '😢', color: 'blue', desc: '100% buồn' },
  ANGRY: { label: 'Angry', emoji: '😡', color: 'red', desc: '100% phẫn nộ' },
  RANDOM_ALL: {
    label: 'Ngẫu nhiên (tất cả)',
    emoji: '🎲',
    color: 'geekblue',
    desc: 'Ngẫu nhiên trong cả 7 cảm xúc',
  },
};

export const BuffQueueTab: React.FC<BuffQueueTabProps> = ({
  workerBaseUrl,
  queueItems = [],
  fbAccounts = [],
  scannedPages = [],
  onRefresh,
  onRunNow,
  onRetry,
  onStop,
  onRemove,
  onClearCompleted,
  onClearAll,
  onEmergencyStop,
  onCreateNew,
  onResume,
  isEmergencyStopped = false,
  quietHoursStatus,
  totalAvailablePages = 50,
  maxParallelTasks = 1,
  onViewHistory,
}) => {
  const { message } = App.useApp();

  // Search & Filter state
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('ALL');
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [groupLimit, setGroupLimit] = useState<Record<string, number>>({ RUNNING: 50, QUEUED: 20 });

  // Quick-add posts to the queue modal
  const [isQuickAddModalOpen, setIsQuickAddModalOpen] = useState(false);
  const [quickAddMode, setQuickAddMode] = useState<'SINGLE' | 'BATCH'>('SINGLE');
  const [quickTargetUrl, setQuickTargetUrl] = useState('');
  const [quickBatchUrls, setQuickBatchUrls] = useState('');
  const [quickTargetLikes, setQuickTargetLikes] = useState<number | 'ALL'>(30);
  const [quickReaction, setQuickReaction] = useState('RANDOM_POSITIVE');
  const [quickDelayMinutes, setQuickDelayMinutes] = useState(0);
  const [quickSpeedMode, setQuickSpeedMode] = useState<'NORMAL' | 'FAST' | 'SMART' | 'SAFE'>('NORMAL');
  const [quickCustomerTag, setQuickCustomerTag] = useState('');
  const [isSubmittingQuickAdd, setIsSubmittingQuickAdd] = useState(false);
  const [toppingUpPartial, setToppingUpPartial] = useState(false);
  const [resolvingReviewId, setResolvingReviewId] = useState<string | null>(null);
  const [movingTopId, setMovingTopId] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<QueueTask | null>(null);
  const [editTargetLikes, setEditTargetLikes] = useState<number | 'ALL'>(30);
  const [editReactionType, setEditReactionType] = useState<string>('RANDOM_POSITIVE');
  const [editDelayMinutes, setEditDelayMinutes] = useState<number | null>(null);
  const [savingEditTask, setSavingEditTask] = useState(false);

  // Post detail modal
  const [selectedTask, setDetailModalTask] = useState<QueueTask | null>(null);
  const detailModalTask = selectedTask && (queueItems.find(t => t.id === selectedTask.id) || selectedTask);

  // Quick paste of a link from the clipboard
  const handlePasteQuickUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && (text.includes('facebook.com') || text.includes('fb.watch') || text.includes('fb.com'))) {
        if (quickAddMode === 'SINGLE') {
          setQuickTargetUrl(text.trim());
        } else {
          setQuickBatchUrls((prev) => (prev ? `${prev}\n${text.trim()}` : text.trim()));
        }
        message.success('Đã dán link Facebook từ clipboard!');
      } else if (text) {
        if (quickAddMode === 'SINGLE') setQuickTargetUrl(text.trim());
        else setQuickBatchUrls((prev) => (prev ? `${prev}\n${text.trim()}` : text.trim()));
      }
    } catch {
      message.info('Vui lòng nhấn Ctrl+V (hoặc Cmd+V) để dán link');
    }
  };

  // Submit a quick add to the queue
  const handleQuickAddSubmit = async () => {
    if (quickAddMode === 'SINGLE') {
      const trimmedUrl = quickTargetUrl.trim();
      if (!trimmedUrl) {
        message.warning('Vui lòng nhập link bài Facebook!');
        return;
      }
      setIsSubmittingQuickAdd(true);
      try {
        const res = await axios.post(`${workerBaseUrl}/api/buff-queue/add`, {
          targetUrl: trimmedUrl,
          targetLikes: quickTargetLikes,
          reactionType: quickReaction,
          delayMinutes: quickDelayMinutes,
          speedMode: quickSpeedMode,
          customerTag: quickCustomerTag.trim(),
          allowRebuff: true,
          source: 'MANUAL_QUICK_ADD',
        });
        if (res.data?.success) {
          message.success(
            res.data.alreadyQueued
              ? 'Bài này đã có trong hàng đợi'
              : 'Đã thêm bài vào hàng đợi xử lý!'
          );
          setIsQuickAddModalOpen(false);
          setQuickTargetUrl('');
          onRefresh();
        } else {
          message.error(res.data?.error || 'Không thêm được vào hàng đợi');
        }
      } catch (err: any) {
        message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
      } finally {
        setIsSubmittingQuickAdd(false);
      }
    } else {
      const lines = quickBatchUrls
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('http://') || l.startsWith('https://'));

      if (lines.length === 0) {
        message.warning('Vui lòng nhập ít nhất 1 link Facebook hợp lệ (bắt đầu bằng http/https)!');
        return;
      }

      setIsSubmittingQuickAdd(true);
      try {
        const res = await axios.post(`${workerBaseUrl}/api/buff-queue/batch-add`, {
          urls: lines,
          targetLikes: quickTargetLikes,
          reactionType: quickReaction,
          delayMinutes: quickDelayMinutes,
          speedMode: quickSpeedMode,
          customerTag: quickCustomerTag.trim(),
          staggerMinutes: 2,
          allowRebuff: true,
        });
        if (res.data?.success) {
          const addedCount = res.data.added?.length || lines.length;
          const skippedCount = res.data.skipped?.length || 0;
          message.success(
            `Đã thêm ${addedCount} bài vào hàng đợi!` +
              (skippedCount > 0 ? ` (bỏ qua ${skippedCount} bài trùng)` : '')
          );
          setIsQuickAddModalOpen(false);
          setQuickBatchUrls('');
          onRefresh();
        } else {
          message.error(res.data?.error || 'Lỗi khi thêm danh sách bài');
        }
      } catch (err: any) {
        message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
      } finally {
        setIsSubmittingQuickAdd(false);
      }
    }
  };

  // Auto-refresh is already handled centrally by useBuffQueue() (useVisibleInterval) in usePolledData.ts.
  // Keeping a second interval here doubled /api/buff-queue/list requests even when the tab was hidden.
  const hasRunning = useMemo(() => queueItems.some((it) => it.status === 'RUNNING'), [queueItems]);

  // Clock ticks every second while a post is running and the tab is visible (for elapsed/remaining display)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunning) return;
    const t = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, [hasRunning]);

  // Metric counts
  const runningItems = useMemo(() => queueItems.filter((i) => i.status === 'RUNNING'), [queueItems]);
  const queuedItems = useMemo(
    () =>
      queueItems
        .filter((i) => i.status === 'QUEUED')
        .sort((a, b) => {
          // Posts scheduled for later wait behind the ones that can run now
          const later = (t: QueueTask) => Number(new Date(t.runAfter || 0).getTime() > now);
          const order = later(a) - later(b) || (later(a) ? 0 : compareRunOrder(a, b));
          if (order !== 0) return order;
          const runDiff = new Date(a.runAfter || a.addedAt || 0).getTime() - new Date(b.runAfter || b.addedAt || 0).getTime();
          if (runDiff !== 0) return runDiff;
          return new Date(a.addedAt || 0).getTime() - new Date(b.addedAt || 0).getTime();
        }),
    [queueItems, now]
  );
  const completedItems = useMemo(() => queueItems.filter((i) => i.status === 'COMPLETED' || i.status === 'PARTIAL'), [queueItems]);
  const partialItems = useMemo(() => queueItems.filter((i) => i.status === 'PARTIAL'), [queueItems]);
  const handleTopUpAllPartial = async () => {
    if (partialItems.length === 0 || toppingUpPartial) return;
    setToppingUpPartial(true);
    try {
      const res = await axios.post(`${workerBaseUrl}/api/buff-queue/topup-partial`, {
        ids: partialItems.map((i) => i.id),
      });
      if (res.data?.success) {
        const count = res.data.count || 0;
        if (count > 0) {
          message.success(`Đã xếp hàng bù lại ${count} đơn thiếu KPI!`);
        } else {
          message.info('Không có đơn thiếu nào đủ điều kiện bù.');
        }
        onRefresh();
      } else {
        message.error(res.data?.error || 'Không bù được danh sách đơn thiếu');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
    } finally {
      setToppingUpPartial(false);
    }
  };
  const interrupted = queueItems.filter(i => i.status === 'NEEDS_REVIEW');
  const stopped = queueItems.filter(i => i.status === 'STOPPED' || i.status === 'CANCELLED');
  const failedItems = useMemo(
    () => queueItems.filter((i) => i.status === 'FAILED' || i.status === 'DEAD_LETTER'),
    [queueItems]
  );

  const handleReviewResolve = async (id: string, action: 'RESUME' | 'COMPLETE' | 'CANCEL') => {
    setResolvingReviewId(id);
    try {
      const res = await axios.post(`${workerBaseUrl}/api/buff-queue/review-resolve/${id}`, { action });
      if (res.data?.success) {
        message.success(
          action === 'RESUME'
            ? 'Đã xếp hàng chạy bù phần còn thiếu!'
            : action === 'COMPLETE'
            ? 'Đã xác nhận hoàn tất đơn.'
            : 'Đã hủy đơn.'
        );
        setDetailModalTask((prev) => (prev?.id === id ? null : prev));
        onRefresh();
      } else {
        message.error(res.data?.error || 'Không xử lý được đơn');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
    } finally {
      setResolvingReviewId(null);
    }
  };

  const openQuickEditTask = (task: QueueTask) => {
    setEditingTask(task);
    setEditTargetLikes(task.targetLikes ?? 30);
    setEditReactionType(task.reactionType || 'RANDOM_POSITIVE');
    setEditDelayMinutes(null);
  };

  const handleSaveQuickEdit = async () => {
    if (!editingTask) return;
    setSavingEditTask(true);
    try {
      const res = await axios.post(`${workerBaseUrl}/api/buff-queue/update/${editingTask.id}`, {
        targetLikes: editTargetLikes,
        reactionType: editReactionType,
        ...(editDelayMinutes === null ? {} : { delayMinutes: editDelayMinutes }),
      });
      if (res.data?.success) {
        message.success('Đã cập nhật đơn trong hàng đợi!');
        setEditingTask(null);
        onRefresh();
      } else {
        message.error(res.data?.error || 'Không cập nhật được đơn');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
    } finally {
      setSavingEditTask(false);
    }
  };

  const handleMoveTop = async (id: string) => {
    setMovingTopId(id);
    try {
      const res = await axios.post(`${workerBaseUrl}/api/buff-queue/move-top/${id}`);
      if (res.data?.success) {
        message.success('Đã đưa bài lên vị trí ưu tiên #1!');
        onRefresh();
      } else {
        message.error(res.data?.error || 'Không đưa được lên đầu hàng');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Lỗi kết nối server');
    } finally {
      setMovingTopId(null);
    }
  };

  // Extract a timestamp to sort the newest queue tasks first
  const getTaskTimestamp = (t: QueueTask): number => {
    if (t.addedAt) {
      const ms = new Date(t.addedAt).getTime();
      if (!isNaN(ms)) return ms;
    }
    if (t.startedAt) {
      const ms = new Date(t.startedAt).getTime();
      if (!isNaN(ms)) return ms;
    }
    if (t.finishedAt) {
      const ms = new Date(t.finishedAt).getTime();
      if (!isNaN(ms)) return ms;
    }
    if (t.id && t.id.startsWith('task_')) {
      const parts = t.id.split('_');
      const ts = parseInt(parts[1], 10);
      if (!isNaN(ts)) return ts;
    }
    return 0;
  };

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    message.success('Đã sao chép link bài!');
  };

  const waitText = (task: QueueTask, position: number) => {
    if (isEmergencyStopped) return 'Đang tạm dừng';
    if (quietHoursStatus?.active) return 'Chờ hết giờ nghỉ đêm';
    const ms = task.runAfter ? new Date(task.runAfter).getTime() - now : 0;
    if (ms > 0) {
      const at = new Date(task.runAfter!).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      return `Chạy lúc ${at} · còn ${formatDuration(ms / 1000)}`;
    }
    return position === 0 ? 'Tiếp theo' : 'Chờ tới lượt';
  };

  /** One post. The left mark and the middle line say what state it is in; rare actions sit in the "..." menu. */
  const renderTask = (task: QueueTask, position: number) => {
    const reaction = REACTION_CONFIG[task.reactionType || 'RANDOM_POSITIVE'] || { label: task.reactionType || 'Like', emoji: '👍' };
    const running = task.status === 'RUNNING';
    const queued = task.status === 'QUEUED';
    const stoppable = (running || queued) && onStop;
    const success = task.result?.success ?? reviewSuccess(task);
    const goal = task.targetLikes === 'ALL' ? task.result?.total ?? task.progress?.total ?? 'tất cả' : task.targetLikes || 30;
    const done = task.progress?.done || 0;
    const total = task.progress?.total || 1;
    const pct = Math.min(100, Math.round((done / total) * 100));
    const timing = running ? getRunTiming(task, now) : null;
    const source = isHunterTask(task)
      ? `Săn bài${task.monitorName ? `: ${task.monitorName}` : ''}`
      : task.source === 'AUTO_OWN_POST'
      ? 'Tự đăng'
      : task.source === 'BATCH_MANUAL'
      ? 'Thêm hàng loạt'
      : 'Thủ công';
    const failed = task.status === 'FAILED' || task.status === 'DEAD_LETTER';
    const [dot, state, tone] = running
      ? ['bg-blue-400 animate-pulse', task.stopRequested ? 'Đang dừng' : 'Đang chạy', 'text-blue-300']
      : queued
      ? ['bg-amber-400', waitText(task, position), 'text-amber-300']
      : task.status === 'COMPLETED'
      ? ['bg-emerald-400', 'Hoàn tất', 'text-emerald-300']
      : task.status === 'PARTIAL'
      ? ['bg-amber-400', 'Xong một phần', 'text-amber-300']
      : task.status === 'NEEDS_REVIEW'
      ? ['bg-purple-400', 'Gián đoạn', 'text-purple-300']
      : failed
      ? ['bg-rose-400', 'Thất bại', 'text-rose-300']
      : ['bg-slate-400', 'Đã dừng', 'text-slate-300'];

    const menu = [
      { key: 'detail', label: 'Chi tiết', onClick: () => setDetailModalTask(task) },
      { key: 'open', label: 'Mở bài trên Facebook', onClick: () => window.open(task.targetUrl, '_blank') },
      { key: 'copy', label: 'Sao chép link', onClick: () => handleCopyLink(task.targetUrl) },
      ...(queued
        ? [
            { key: 'top', label: 'Đưa lên đầu hàng', disabled: movingTopId === task.id, onClick: () => handleMoveTop(task.id) },
            { key: 'edit', label: 'Sửa', onClick: () => openQuickEditTask(task) },
          ]
        : []),
      ...(!queued && !running && onViewHistory
        ? [{ key: 'history', label: 'Xem trong Lịch sử', onClick: () => onViewHistory(task.targetUrl) }]
        : []),
      ...(task.status === 'NEEDS_REVIEW' && canResumeReview(task)
        ? [{ key: 'complete', label: 'Đánh dấu đã xong', onClick: () => handleReviewResolve(task.id, 'COMPLETE') }]
        : []),
      ...(queued && stoppable ? [{ key: 'stop', label: 'Dừng bài này', onClick: () => onStop!(task.id) }] : []),
      { type: 'divider' as const },
      { key: 'remove', label: 'Xóa khỏi hàng đợi', danger: true, onClick: () => onRemove(task.id) },
    ];

    return (
      <div key={task.id} className="flex items-start gap-3 border-t border-white/[0.06] px-4 py-3">
        <div className="flex h-5 w-6 shrink-0 items-center justify-center text-[13px] font-semibold tabular-nums text-amber-300">
          {queued ? position + 1 : <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <button
            type="button"
            onClick={() => setDetailModalTask(task)}
            title={task.targetUrl}
            className="block max-w-full truncate text-left text-[13px] font-medium text-slate-100 hover:text-blue-300 cursor-pointer"
          >
            {task.targetUrl.replace(/^https?:\/\/(www\.)?/, '')}
          </button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 tabular-nums">
            <span className={`font-medium ${tone}`}>{state}</span>
            {!queued && !running && <span>{success}/{goal} thành công</span>}
            <span title={reaction.label}>
              {reaction.emoji} {task.targetLikes === 'ALL' ? 'Tất cả Page' : `${task.targetLikes || 30} Page`}
            </span>
            {task.enableComment && <span>Có bình luận</span>}
            {task.enableShare && <span>Có chia sẻ</span>}
            <span>{source}</span>
            {task.customerTag && <span>{task.customerTag}</span>}
          </div>
          {running && (
            <div className="flex items-center gap-3 pt-0.5">
              <Progress percent={pct} size="small" showInfo={false} strokeColor="#3b82f6" className="m-0 max-w-md flex-1" />
              <span className="shrink-0 text-xs text-slate-300 tabular-nums">
                {done}/{total} Page
                {timing && timing.remaining !== null && ` · còn ~${formatDuration(timing.remaining)}`}
              </span>
            </div>
          )}
          {!running && !queued && task.status !== 'COMPLETED' && (task.error || task.result?.note) && (
            <div className="truncate text-xs text-slate-500" title={task.error || task.result?.note}>
              {task.error || task.result?.note}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {queued && (
            <Button size="small" onClick={() => onRunNow(task.id)}>Chạy ngay</Button>
          )}
          {running && onStop && (
            <Button size="small" danger loading={Boolean(task.stopRequested)} disabled={Boolean(task.stopRequested)} onClick={() => onStop(task.id)}>
              {task.stopRequested ? 'Đang dừng' : 'Dừng'}
            </Button>
          )}
          {task.status === 'NEEDS_REVIEW' && (
            <Button
              size="small"
              loading={resolvingReviewId === task.id}
              onClick={() => handleReviewResolve(task.id, canResumeReview(task) ? 'RESUME' : 'COMPLETE')}
            >
              {canResumeReview(task) ? 'Chạy bù' : 'Xong'}
            </Button>
          )}
          {(failed || task.status === 'STOPPED' || task.status === 'PARTIAL') && (
            <Button size="small" onClick={() => onRetry(task.id)}>Thử lại</Button>
          )}
          <Dropdown trigger={['click']} menu={{ items: menu }}>
            <Button size="small" type="text" icon={<MoreOutlined />} aria-label="Thao tác khác" />
          </Dropdown>
        </div>
      </div>
    );
  };

  const matches = (task: QueueTask) => {
    const kw = searchKeyword.trim().toLowerCase();
    return !kw || [task.targetUrl, task.monitorName, task.customerTag, task.id].some((v) => (v || '').toLowerCase().includes(kw));
  };
  const newestFirst = (list: QueueTask[]) => [...list].sort((a, b) => getTaskTimestamp(b) - getTaskTimestamp(a));
  const groups = [
    { key: 'RUNNING' as const, label: 'Đang chạy', dot: 'bg-blue-400', items: runningItems, empty: 'Không có bài nào đang chạy' },
    { key: 'QUEUED' as const, label: 'Đang chờ', dot: 'bg-amber-400', items: queuedItems, empty: 'Không có bài nào đang chờ' },
    { key: 'ATTENTION' as const, label: 'Cần xử lý', dot: 'bg-rose-400', items: newestFirst([...interrupted, ...failedItems, ...stopped]), empty: '' },
    { key: 'COMPLETED' as const, label: 'Đã xong', dot: 'bg-emerald-400', items: newestFirst(completedItems), empty: '' },
  ];

  return (
    <div className="space-y-4">
      {/* 1. Header Banner & Queue Control */}
      <div className="app-surface p-4 sm:p-5 rounded-2xl border border-slate-800/80 bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-semibold text-slate-100 m-0 whitespace-nowrap">Hàng đợi tự động</h2>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                  isEmergencyStopped ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isEmergencyStopped ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                {isEmergencyStopped ? 'Tạm dừng' : 'Đang hoạt động'}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap bg-blue-500/10 text-blue-400 border border-blue-500/25">
                {maxParallelTasks <= 1 ? 'Tuần tự 1 bài/lượt' : `${maxParallelTasks} bài song song`}
              </span>
              {quietHoursStatus?.active && (
                <Tag color="purple" className="m-0 text-[11px] border-purple-500/40 whitespace-nowrap">
                  🌙 Giờ nghỉ đêm ({quietHoursStatus.start} – {quietHoursStatus.end}) · chạy tiếp {quietHoursStatus.resumeAt ? new Date(quietHoursStatus.resumeAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''}
                </Tag>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {partialItems.length > 0 && (
              <Button
                size="small"
                loading={toppingUpPartial}
                onClick={handleTopUpAllPartial}
                className="bg-amber-500/15 border-amber-500/40 text-amber-300 hover:!border-amber-400 font-semibold"
              >
                Bù tất cả đơn thiếu ({partialItems.length})
              </Button>
            )}
            {completedItems.length > 0 && (
              <Button type="text" onClick={onClearCompleted} className="text-slate-400 hover:text-slate-200">
                Dọn bài đã xong ({completedItems.length})
              </Button>
            )}
            {queueItems.length > 0 && onClearAll && (
              <Button type="text" danger onClick={onClearAll} className="hover:bg-rose-950/40">
                Xóa tất cả ({queueItems.length})
              </Button>
            )}
            <Button onClick={onRefresh} icon={<ReloadOutlined />}>
              Làm mới
            </Button>
            {isEmergencyStopped && onResume && (
              <Button onClick={onResume} className="border-emerald-500 text-emerald-400">Chạy lại</Button>
            )}
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              onClick={() => setIsQuickAddModalOpen(true)}
              className="font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 border-none shadow-sm flex items-center gap-1.5"
            >
              Thêm nhanh vào hàng đợi
            </Button>
            {onCreateNew && (
              <Button
                icon={<PlusOutlined />}
                onClick={onCreateNew}
                className="text-slate-300 border-slate-700 hover:border-slate-500 text-xs"
              >
                Cài đặt đầy đủ
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Posts grouped by state: running, waiting in run order, needs attention, done */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {[{ key: 'ALL' as const, label: 'Tất cả', dot: '', items: queueItems }, ...groups].map((g) => (
            <button
              key={g.key}
              type="button"
              aria-pressed={filterStatus === g.key}
              onClick={() => setFilterStatus(g.key)}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] cursor-pointer transition-colors ${
                filterStatus === g.key ? 'bg-white/15 font-medium text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {g.dot && <span className={`h-2 w-2 rounded-full ${g.dot}`} />}
              {g.label}
              <span className="tabular-nums">{g.items.length}</span>
            </button>
          ))}
        </div>
        <Input
          placeholder="Tìm link hoặc khách hàng"
          prefix={<SearchOutlined className="text-slate-400" />}
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
          allowClear
          className="w-full sm:w-60"
        />
      </div>

      {queueItems.length === 0 ? (
        <div className="app-surface rounded-2xl py-14 text-center">
          <div className="text-sm font-semibold text-slate-200">Hàng đợi trống</div>
          <p className="mb-4 mt-1 text-[13px] text-slate-400">Thêm link bài, app sẽ chạy lần lượt từng bài.</p>
          <Button type="primary" onClick={() => setIsQuickAddModalOpen(true)}>Thêm vào hàng đợi</Button>
        </div>
      ) : (
        groups
          .filter((g) => (filterStatus === 'ALL' ? g.items.length > 0 || g.empty : g.key === filterStatus))
          .map((g) => {
            const items = g.items.map((task, i) => ({ task, i })).filter(({ task }) => matches(task));
            const limit = groupLimit[g.key] || 10;
            return (
              <section key={g.key} className="app-surface overflow-hidden rounded-2xl">
                <h3 className="m-0 flex items-center gap-2 px-4 py-3 text-sm font-semibold text-slate-100">
                  <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} />
                  {g.label}
                  <span className="font-normal text-slate-400 tabular-nums">{g.items.length} bài</span>
                </h3>
                {items.length === 0 ? (
                  <div className="border-t border-white/[0.06] px-4 py-4 text-[13px] text-slate-500">
                    {searchKeyword.trim() ? 'Không có bài nào khớp' : g.empty || 'Chưa có bài nào'}
                  </div>
                ) : (
                  items.slice(0, limit).map(({ task, i }) => renderTask(task, i))
                )}
                {items.length > limit && (
                  <button
                    type="button"
                    onClick={() => setGroupLimit((prev) => ({ ...prev, [g.key]: limit + 20 }))}
                    className="w-full border-t border-white/[0.06] py-2.5 text-[13px] text-blue-300 hover:bg-white/[0.04] cursor-pointer"
                  >
                    Xem thêm {Math.min(20, items.length - limit)} bài (còn {items.length - limit})
                  </button>
                )}
              </section>
            );
          })
      )}

      <Modal
        title={
          <div className="flex items-center gap-2 text-base font-bold text-slate-100">
            <UnorderedListOutlined className="text-cyan-400" />
            <span>Chi tiết lượt buff & Danh sách Fanpage</span>
          </div>
        }
        open={Boolean(detailModalTask)}
        onCancel={() => setDetailModalTask(null)}
        footer={[
          <Button key="close" onClick={() => setDetailModalTask(null)} className="text-xs">
            Đóng
          </Button>,
          detailModalTask && (detailModalTask.status === 'QUEUED' || detailModalTask.status === 'RUNNING') && onStop && (
            <Button
              key="stopTask"
              danger
              icon={<StopOutlined />}
              disabled={Boolean(detailModalTask.stopRequested)}
              onClick={() => {
                onStop(detailModalTask.id);
                setDetailModalTask(null);
              }}
              className="text-xs"
            >
              {detailModalTask.status === 'QUEUED' ? 'Bỏ qua (Dừng)' : 'Dừng bài này'}
            </Button>
          ),
          detailModalTask && detailModalTask.status !== 'RUNNING' && (
            <Button
              key="removeTask"
              danger
              type="text"
              icon={<DeleteOutlined />}
              onClick={() => {
                onRemove(detailModalTask.id);
                setDetailModalTask(null);
              }}
              className="text-xs"
            >
              Xóa khỏi hàng đợi
            </Button>
          ),
          detailModalTask?.status !== 'QUEUED' && detailModalTask?.status !== 'RUNNING' && onViewHistory && (
            <Button
              key="viewHistory"
              type="primary"
              icon={<HistoryOutlined />}
              onClick={() => {
                const url = detailModalTask.targetUrl;
                setDetailModalTask(null);
                onViewHistory(url);
              }}
              className="bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold"
            >
              Xem trong Lịch sử
            </Button>
          ),
          detailModalTask?.status === 'QUEUED' && (
            <Button
              key="runNow"
              type="primary"
              icon={<ThunderboltOutlined />}
              onClick={() => {
                if (detailModalTask) onRunNow(detailModalTask.id);
                setDetailModalTask(null);
              }}
              className="bg-amber-600 hover:bg-amber-500 text-xs"
            >
              Chạy ngay
            </Button>
          ),
        ]}
        width={780}
        className="dark-modal"
      >
        {detailModalTask && (
          <div className="space-y-4 py-2 text-xs">
            {/* Post info: link on one line, then status, target and result on the next */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-[13px] text-slate-300" title={detailModalTask.targetUrl}>
                  {detailModalTask.targetUrl}
                </span>
                <Button size="small" type="text" icon={<CopyOutlined />} onClick={() => handleCopyLink(detailModalTask.targetUrl)}>
                  Sao chép
                </Button>
                <Button size="small" type="text" icon={<ExportOutlined />} onClick={() => window.open(detailModalTask.targetUrl, '_blank')}>
                  Mở bài
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-slate-300 tabular-nums">
                <span>
                {detailModalTask.status === 'RUNNING' ? (
                  <Tag color="processing" icon={<LoadingOutlined spin />}>Đang buff</Tag>
                ) : detailModalTask.status === 'QUEUED' ? (
                  <Tag color="warning">Đã xếp hàng</Tag>
                ) : detailModalTask.status === 'COMPLETED' ? (
                  <Tag color="success">Hoàn tất</Tag>
                ) : detailModalTask.status === 'PARTIAL' ? (
                  <Tag color="warning">Xong một phần</Tag>
                ) : detailModalTask.status === 'NEEDS_REVIEW' ? (
                  <Tag color="purple">Gián đoạn</Tag>
                ) : detailModalTask.status === 'STOPPED' || detailModalTask.status === 'CANCELLED' ? (
                  <Tag>Đã dừng</Tag>
                ) : (
                  <Tag color="error">Thất bại</Tag>
                )}
                </span>
                <span>
                  {REACTION_CONFIG[detailModalTask.reactionType || 'RANDOM_POSITIVE']?.emoji}{' '}
                  {REACTION_CONFIG[detailModalTask.reactionType || 'RANDOM_POSITIVE']?.label || detailModalTask.reactionType}
                </span>
                <span>Mục tiêu {detailModalTask.targetLikes === 'ALL' ? 'tất cả Page' : `${detailModalTask.targetLikes || 30} Page`}</span>
                {detailModalTask.status === 'QUEUED' && detailModalTask.runAfter && (
                  <span>Chạy lúc {new Date(detailModalTask.runAfter).toLocaleTimeString('vi-VN')}</span>
                )}
                {detailModalTask.result && detailModalTask.status !== 'RUNNING' && (
                  <span title="Tổng các lần chạy">
                    Thành công {detailModalTask.result.success}/{detailModalTask.result.total}
                  </span>
                )}
                {!!detailModalTask.result?.durationSec && detailModalTask.status !== 'RUNNING' && (
                  <span>{formatDuration(detailModalTask.result.durationSec)}</span>
                )}
              </div>
            </div>

            {detailModalTask.status === 'NEEDS_REVIEW' && <div className="p-3 rounded-xl bg-purple-950/30 text-purple-200">
              Đã lưu {reviewSuccess(detailModalTask)} lượt thành công
              {detailModalTask.savedAt && ' · ' + new Date(detailModalTask.savedAt).toLocaleString('vi-VN')}
              {detailModalTask.source === 'LIVE_SNAPSHOT' && ' · Bản lưu trực tiếp để đối chiếu'}
            </div>}
            {/* One run: the filters below already show the same counts */}
            {new Set((detailModalTask.pageDetails || []).map((d) => d.runStartedAt || '')).size > 1 && (
              <RunBreakdown rows={detailModalTask.pageDetails || []} start={detailModalTask.runStartedAt} />
            )}
            <div className="space-y-2">
              <span className="font-semibold text-slate-200">Kết quả từng Page</span>

              {detailModalTask.pageDetails && detailModalTask.pageDetails.length > 0 ? (
                <PageResults key={detailModalTask.id} rows={detailModalTask.pageDetails} />
              ) : (
                <div className="p-6 text-center text-slate-500 bg-slate-900/40 rounded-lg border border-slate-800/80">
                  {detailModalTask.status === 'QUEUED'
                    ? 'Bài đang trong hàng đợi. Khi chạy, từng Fanpage like bài sẽ hiện trực tiếp ở đây.'
                    : 'Bài này chưa có log chi tiết.'}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* 7. QUICK-ADD POSTS TO QUEUE MODAL */}
      <Modal
        title={
          <div className="flex items-center gap-2.5 text-slate-100">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <ThunderboltOutlined className="text-base" />
            </div>
            <div>
              <div className="text-sm sm:text-base font-bold">Thêm nhanh bài vào hàng đợi</div>
              <div className="text-[11px] font-normal text-slate-400">
                Tự lên lịch & phân Fanpage để buff khi tới lượt
              </div>
            </div>
          </div>
        }
        open={isQuickAddModalOpen}
        onCancel={() => !isSubmittingQuickAdd && setIsQuickAddModalOpen(false)}
        footer={[
          <Button
            key="cancel"
            onClick={() => setIsQuickAddModalOpen(false)}
            disabled={isSubmittingQuickAdd}
            className="text-xs"
          >
            Đóng
          </Button>,
          <Button
            key="submit"
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={isSubmittingQuickAdd}
            onClick={handleQuickAddSubmit}
            className="font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 border-none text-xs"
          >
            {isSubmittingQuickAdd ? 'Đang thêm...' : '⚡ Thêm vào hàng đợi ngay'}
          </Button>,
        ]}
        width={680}
        className="dark-modal"
      >
        <div className="space-y-4 py-2 text-xs">
          {/* Single post or multiple posts tab */}
          <Segmented
            block
            value={quickAddMode}
            onChange={(val) => setQuickAddMode(val as 'SINGLE' | 'BATCH')}
            options={[
              { label: '⚡ Một link bài', value: 'SINGLE' },
              { label: '📋 Thêm nhiều link cùng lúc', value: 'BATCH' },
            ]}
            className="bg-slate-950 border border-slate-800 text-xs p-1"
          />

          {/* Link input */}
          {quickAddMode === 'SINGLE' ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200">
                  Link bài Facebook:
                </label>
                <Button
                  size="small"
                  type="text"
                  onClick={handlePasteQuickUrl}
                  className="text-cyan-400 hover:text-cyan-300 text-xs p-0 h-auto"
                >
                  📋 Dán từ clipboard
                </Button>
              </div>
              <Input
                value={quickTargetUrl}
                onChange={(e) => setQuickTargetUrl(e.target.value)}
                placeholder="https://www.facebook.com/permalink.php?story_fbid=... or /reel/..."
                className="bg-slate-950 border-slate-700 text-slate-100 text-xs rounded-lg font-mono py-2"
                allowClear
                onPressEnter={handleQuickAddSubmit}
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200">
                  Link Facebook (mỗi dòng 1 link):
                </label>
                <div className="flex items-center gap-2">
                  <Button
                    size="small"
                    type="text"
                    onClick={handlePasteQuickUrl}
                    className="text-cyan-400 hover:text-cyan-300 text-xs p-0 h-auto"
                  >
                    📋 Dán từ clipboard
                  </Button>
                  <span className="text-[11px] text-cyan-400 font-mono">
                    {quickBatchUrls.split('\n').filter((l) => l.trim().startsWith('http')).length} link hợp lệ
                  </span>
                </div>
              </div>
              <TextArea
                rows={4}
                value={quickBatchUrls}
                onChange={(e) => setQuickBatchUrls(e.target.value)}
                placeholder="https://www.facebook.com/post1&#10;https://www.facebook.com/post2&#10;https://www.facebook.com/post3"
                className="bg-slate-950 border-slate-700 text-slate-100 text-xs rounded-lg font-mono"
              />
            </div>
          )}

          {/* Like target per post */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-200">
                Mục tiêu like mỗi bài:
              </label>
              <span className="text-xs font-bold text-amber-400 font-mono">
                {quickTargetLikes === 'ALL'
                  ? `Tất cả Page (${scannedPages.length || totalAvailablePages} Page)`
                  : `${quickTargetLikes} Like`}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { value: 30, label: '30 like', hint: 'Khởi động' },
                { value: 50, label: '50 like', hint: 'Phổ biến' },
                { value: 100, label: '100 like', hint: 'Tiêu chuẩn' },
                { value: 200, label: '200 Like', hint: 'KPI Cao' },
                { value: 'ALL', label: '👑 Tất cả Page', hint: 'Toàn bộ Page' },
              ].map((opt) => {
                const isSelected = quickTargetLikes === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setQuickTargetLikes(opt.value as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500 shadow-sm'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="text-[10px] opacity-60 ml-1.5">({opt.hint})</span>
                  </button>
                );
              })}
              <InputNumber
                min={1}
                max={5000}
                precision={0}
                size="small"
                placeholder="Số like khác"
                value={typeof quickTargetLikes === 'number' ? quickTargetLikes : undefined}
                onChange={(val) => {
                  const n = Number(val);
                  if (Number.isFinite(n) && n >= 1) setQuickTargetLikes(Math.floor(n));
                }}
                addonAfter="Like"
                className="w-32 font-mono font-semibold"
              />
            </div>
          </div>

          {/* Reaction */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-200">Cảm xúc:</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { val: 'RANDOM_POSITIVE', label: '✨ Tự nhiên', desc: 'Like + Love + Care' },
                { val: 'LIKE', label: '👍 Like', desc: '100% Like xanh' },
                { val: 'LOVE', label: '❤️ Love', desc: '100% tim đỏ' },
                { val: 'CARE', label: '🥰 Care', desc: '100% Care' },
              ].map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => setQuickReaction(item.val)}
                  className={`p-2.5 rounded-lg text-left border transition-all cursor-pointer ${
                    quickReaction === item.val
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500 shadow-sm'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <div className="text-xs font-bold">{item.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Schedule & speed */}
          <Row gutter={[12, 12]}>
            <Col xs={24} sm={12}>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-200">
                  Lịch bắt đầu:
                </label>
                <Select
                  value={quickDelayMinutes}
                  onChange={setQuickDelayMinutes}
                  className="w-full"
                  options={[
                    { label: '⚡ Chạy ngay khi có chỗ trống (0 phút)', value: 0 },
                    { label: '⏱️ Chờ 5 phút rồi chạy', value: 5 },
                    { label: '⏱️ Chờ 10 phút rồi chạy', value: 10 },
                    { label: '⏱️ Chờ 15 phút rồi chạy', value: 15 },
                    { label: '⏱️ Chờ 30 phút rồi chạy', value: 30 },
                  ]}
                />
              </div>
            </Col>

            <Col xs={24} sm={12}>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-200">
                  Tốc độ xử lý:
                </label>
                <Select
                  value={quickSpeedMode}
                  onChange={setQuickSpeedMode}
                  className="w-full"
                  options={[
                    { label: '🚀 NHANH — Tốc độ cao (2.0s)', value: 'FAST' },
                    { label: '⚖️ THƯỜNG — Nhanh & ổn định (Khuyên dùng)', value: 'NORMAL' },
                    { label: '🛡️ THÔNG MINH — Tự điều chỉnh (3.0s+)', value: 'SMART' },
                    { label: '🐢 AN TOÀN — Giãn cách nhiều (5.5s)', value: 'SAFE' },
                  ]}
                />
              </div>
            </Col>
          </Row>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-200">
              Nhãn khách hàng / Chiến dịch (không bắt buộc):
            </label>
            <Input
              size="small"
              allowClear
              maxLength={60}
              placeholder="VD: Shop Hoa Lan — giúp lọc riêng ở Báo cáo tuần"
              value={quickCustomerTag}
              onChange={(e) => setQuickCustomerTag(e.target.value)}
              className="bg-slate-950 border-slate-700 text-slate-100 text-xs rounded-lg"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
            <span className="text-amber-400 text-sm">💡</span>
            <span>
              Bài được xếp hàng và chạy tự động. Hệ thống tự thay mọi Page bị checkpoint hoặc bị ẩn.
            </span>
          </div>
        </div>
      </Modal>

      {/* Quick edit QUEUED task modal */}
      <Modal
        title={<span className="text-slate-100">Sửa nhanh đơn hàng chờ</span>}
        open={Boolean(editingTask)}
        onCancel={() => setEditingTask(null)}
        onOk={handleSaveQuickEdit}
        confirmLoading={savingEditTask}
        okText="Lưu thay đổi"
        cancelText="Hủy"
        width={440}
        className="dark-modal"
      >
        {editingTask && (
          <div className="space-y-4 pt-2 text-slate-200">
            <div className="text-[11px] text-slate-400 truncate bg-slate-900/70 px-3 py-2 rounded-lg border border-slate-800">
              {editingTask.targetUrl}
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1.5 block">Số lượng Like / Tương tác</label>
              <Select
                value={editTargetLikes}
                onChange={(v) => setEditTargetLikes(v)}
                className="w-full"
                options={[
                  { value: 15, label: '15 likes' },
                  { value: 30, label: '30 likes' },
                  { value: 50, label: '50 likes' },
                  { value: 80, label: '80 likes' },
                  { value: 100, label: '100 likes' },
                  { value: 150, label: '150 likes' },
                  { value: 200, label: '200 likes' },
                  { value: 'ALL', label: 'Tất cả Page' },
                ]}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1.5 block">Cảm xúc</label>
              <Select
                value={editReactionType}
                onChange={(v) => setEditReactionType(v)}
                className="w-full"
                options={[
                  { value: 'RANDOM_POSITIVE', label: 'Ngẫu nhiên (Like / Love / Care)' },
                  { value: 'LIKE', label: 'Thích (Like)' },
                  { value: 'LOVE', label: 'Yêu thích (Love)' },
                  { value: 'CARE', label: 'Thương thương (Care)' },
                  { value: 'HAHA', label: 'Haha' },
                  { value: 'WOW', label: 'Wow' },
                ]}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1.5 block">Đổi thời gian chờ (để trống để giữ lịch, nhập 0 để chạy ngay)</label>
              <InputNumber
                min={0}
                max={240}
                value={editDelayMinutes}
                precision={0}
                placeholder={editingTask.runAfter ? new Date(editingTask.runAfter).toLocaleString('vi-VN') : 'Giữ lịch hiện tại'}
                onChange={(v) => setEditDelayMinutes(v == null ? null : Number(v))}
                addonAfter="phút"
                className="w-full"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default BuffQueueTab;
