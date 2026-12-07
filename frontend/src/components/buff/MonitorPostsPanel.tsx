import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Badge, Button, Segmented, Spin, Tooltip } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';

export interface MonitorPostEntry {
  url: string;
  normalizedUrl: string;
  title: string;
  postedAt?: number | null;
  publishedAt?: string | null;
  postedTime?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  status: 'BASELINE' | 'PINNED' | 'OLD_POST' | 'ALREADY_BUFFED' | 'SKIPPED_LIMIT' | 'SKIPPED_ENOUGH_LIKES' | 'SKIPPED_FILTER' | 'QUEUED';
  reactions?: number | null;
  taskId: string | null;
  note: string | null;
  task: {
    id: string;
    status: string;
    runAfter: string | null;
    progress: { done: number; total: number } | null;
    result: { success: number; total: number } | null;
    targetLikes: number | 'ALL';
    error: string | null;
  } | null;
  buffed: { totalSuccess: number; lastBuffedAt: string | null } | null;
}

type PostFilter = 'ALL' | 'CAUGHT' | 'SKIPPED' | 'IGNORED';

interface Props {
  workerBaseUrl: string;
  monitorId: string;
  onQueueUrl: (url: string) => void;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?facebook\.com\/?/i, 'facebook.com/').replace(/\/$/, '');
}

// Current buff state of a logged post: the live queue task wins, then buff history, then the scan decision
function describe(entry: MonitorPostEntry): { badge: 'default' | 'processing' | 'success' | 'error' | 'warning'; text: string; detail?: string } {
  const t = entry.task;
  if (t) {
    if (t.status === 'RUNNING') return { badge: 'processing', text: t.progress?.total ? `Đang buff ${t.progress.done}/${t.progress.total}` : 'Đang buff' };
    if (t.status === 'QUEUED') {
      const wait = t.runAfter ? new Date(t.runAfter).getTime() - Date.now() : 0;
      return { badge: 'warning', text: 'Chờ buff', detail: wait > 60000 ? `bắt đầu sau ${Math.ceil(wait / 60000)} phút` : undefined };
    }
    if (t.status === 'COMPLETED') return { badge: 'success', text: 'Đã buff', detail: t.result ? `${t.result.success}/${t.result.total} likes` : undefined };
    if (t.status === 'PARTIAL') return { badge: 'warning', text: 'Xong một phần', detail: t.result ? `${t.result.success}/${t.result.total} likes` : undefined };
    if (t.status === 'FAILED') return { badge: 'error', text: 'Thất bại', detail: t.error || undefined };
    if (t.status === 'NEEDS_REVIEW') return { badge: 'warning', text: 'Cần xem lại', detail: t.error || undefined };
    if (t.status === 'CANCELLED' || t.status === 'STOPPED') return { badge: 'default', text: 'Đã hủy' };
  }
  if (entry.buffed) return { badge: 'success', text: 'Đã buff', detail: `${entry.buffed.totalSuccess} like · ${formatTime(entry.buffed.lastBuffedAt)}` };
  switch (entry.status) {
    case 'BASELINE':
      return { badge: 'default', text: 'Bài cũ (mốc ban đầu)', detail: 'Đã có trước khi bắt đầu theo dõi' };
    case 'PINNED':
      return { badge: 'default', text: 'Bài ghim, bỏ qua' };
    case 'OLD_POST':
      return { badge: 'default', text: 'Bài cũ, bỏ qua', detail: entry.note || 'Đăng trước khi theo dõi' };
    case 'SKIPPED_LIMIT':
      return { badge: 'warning', text: 'Bị giữ do giới hạn ngày', detail: 'Tự thử lại khi qua ngày mới' };
    case 'SKIPPED_ENOUGH_LIKES':
      return { badge: 'default', text: 'Đủ like, bỏ qua', detail: entry.note || 'Vượt ngưỡng like sẵn có' };
    case 'SKIPPED_FILTER':
      return { badge: 'default', text: 'Bỏ qua theo lọc', detail: entry.note || 'Không khớp từ khóa hoặc bỏ từ Telegram' };
    case 'ALREADY_BUFFED':
      return { badge: 'success', text: 'Đã buff trước đó' };
    case 'QUEUED':
      return { badge: 'default', text: 'Task đã bị xóa khỏi hàng đợi', detail: 'Hàng đợi bị dọn trước khi lưu kết quả' };
    default:
      return { badge: 'default', text: entry.status };
  }
}

function matchesFilter(entry: MonitorPostEntry, filter: PostFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'CAUGHT') return entry.status === 'QUEUED';
  if (filter === 'SKIPPED') return entry.status === 'SKIPPED_LIMIT' || entry.status === 'SKIPPED_ENOUGH_LIKES' || entry.status === 'SKIPPED_FILTER';
  return entry.status === 'BASELINE' || entry.status === 'PINNED' || entry.status === 'OLD_POST' || entry.status === 'ALREADY_BUFFED';
}

export default function MonitorPostsPanel({ workerBaseUrl, monitorId, onQueueUrl }: Props) {
  const [posts, setPosts] = useState<MonitorPostEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PostFilter>('ALL');
  const inFlightRef = useRef(false);
  const lastJsonRef = useRef('');

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const res = await axios.get(`${workerBaseUrl}/api/buff-monitors/${monitorId}/posts`);
      if (res.data?.success) {
        const next = res.data.posts || [];
        const sig = JSON.stringify(next);
        if (sig !== lastJsonRef.current) {
          lastJsonRef.current = sig;
          setPosts(next);
        }
        setError(null);
      } else {
        setError(res.data?.error || 'Không tải được danh sách bài');
      }
    } catch (err: any) {
      setError(err.response?.data?.error || err.message);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [workerBaseUrl, monitorId]);

  useEffect(() => {
    load();
  }, [load]);
  useVisibleInterval(load, 10000);

  const counts = useMemo(() => {
    const list = posts || [];
    let caught = 0;
    let skipped = 0;
    let ignored = 0;
    for (const p of list) {
      if (p.status === 'QUEUED') caught++;
      else if (p.status === 'SKIPPED_LIMIT' || p.status === 'SKIPPED_ENOUGH_LIKES' || p.status === 'SKIPPED_FILTER') skipped++;
      else ignored++;
    }
    return { ALL: list.length, CAUGHT: caught, SKIPPED: skipped, IGNORED: ignored };
  }, [posts]);

  const visible = useMemo(
    () => (posts ? posts.filter((p) => matchesFilter(p, filter)) : []),
    [posts, filter]
  );

  if (posts === null) {
    return <div className="py-6 text-center">{error ? <span className="text-xs text-rose-300">{error}</span> : <Spin size="small" />}</div>;
  }

  return (
    <div className="py-1">
      <div className="flex items-center justify-between gap-3 mb-2">
        <Segmented<PostFilter>
          size="small"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: `Tất cả ${counts.ALL}` },
            { value: 'CAUGHT', label: `Đã bắt ${counts.CAUGHT}` },
            ...(counts.SKIPPED > 0 ? [{ value: 'SKIPPED' as PostFilter, label: `Bị giữ ${counts.SKIPPED}` }] : []),
            { value: 'IGNORED', label: `Bài cũ / bỏ qua ${counts.IGNORED}` },
          ]}
        />
        <Button size="small" type="text" icon={<ReloadOutlined />} loading={loading} onClick={load} aria-label="Tải lại danh sách bài" />
      </div>
      {posts.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">
          Chưa có bài nào được ghi nhận. Bài sẽ hiện ở đây sau lần quét tới.
        </div>
      ) : visible.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">Không có bài nào trong bộ lọc này.</div>
      ) : (
        <div className="rounded-lg border border-slate-800 divide-y divide-slate-800/70 max-h-80 overflow-y-auto">
          {visible.map((entry) => {
            const d = describe(entry);
            const canBuff = !entry.task || ['FAILED', 'CANCELLED', 'STOPPED'].includes(entry.task.status);
            const showBuff = canBuff && !entry.buffed && (entry.status === 'SKIPPED_LIMIT' || entry.status === 'SKIPPED_ENOUGH_LIKES' || entry.status === 'SKIPPED_FILTER' || entry.status === 'BASELINE' || entry.status === 'OLD_POST' || entry.task);
            const postedLabel = entry.publishedAt ? formatTime(entry.publishedAt) : (entry.postedTime || '');
            return (
              <div key={entry.normalizedUrl} className="px-3 py-2 flex items-center gap-3 text-xs">
                <div
                  className="w-28 shrink-0 text-slate-500 tabular-nums"
                  title={postedLabel ? `Đăng lúc ${postedLabel} · Bắt lúc ${formatTime(entry.firstSeenAt)}` : `Thấy lần cuối ${formatTime(entry.lastSeenAt)}`}
                >
                  <div>{postedLabel || formatTime(entry.firstSeenAt)}</div>
                  {postedLabel && <div className="text-[10px] text-slate-600">bắt {formatTime(entry.firstSeenAt)}</div>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div className="text-slate-200 truncate">{entry.title || 'Bài viết Facebook'}</div>
                    {typeof entry.reactions === 'number' && entry.reactions > 0 && (
                      <span className="shrink-0 text-[10px] px-1.5 py-px rounded bg-slate-800 text-slate-300 tabular-nums">
                        👍 {entry.reactions}
                      </span>
                    )}
                  </div>
                  <a href={entry.url} target="_blank" rel="noopener noreferrer" className="block truncate text-[11px] text-blue-400 hover:underline">
                    {shortUrl(entry.url)}
                  </a>
                </div>
                <div className="w-44 shrink-0">
                  <Tooltip title={d.detail}>
                    <div>
                      <Badge status={d.badge} text={<span className="text-[11px] text-slate-300">{d.text}</span>} />
                      {d.detail && <div className="text-[10px] text-slate-500 truncate pl-3.5">{d.detail}</div>}
                    </div>
                  </Tooltip>
                </div>
                <div className="w-24 shrink-0 text-right">
                  {showBuff && (
                    <Button size="small" onClick={() => onQueueUrl(entry.url)}>
                      Buff ngay
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
