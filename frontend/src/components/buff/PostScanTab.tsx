import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { App, Badge, Button, DatePicker, Dropdown, Empty, Input, InputNumber, Segmented, Select, Space, Switch, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { AimOutlined, CheckSquareOutlined, CommentOutlined, DownloadOutlined, ExportOutlined, LikeOutlined, PlusOutlined, ReloadOutlined, SearchOutlined, ShareAltOutlined, StopOutlined, ThunderboltOutlined } from '@ant-design/icons';

// Post scanner (ported from the TOOLZUTTER feed hunter): read posts of a Group / Fanpage / keyword search
// with caption, posted time and engagement counts, then send the chosen posts to buff. Read-only scan.

export interface ScannedPost {
  id?: string;
  url: string;
  normalizedUrl: string;
  author?: string;
  caption: string;
  previewCover?: string;
  mediaType?: 'VIDEO' | 'IMAGE' | 'TEXT';
  postedTime?: string;
  publishedAt?: string;
  reactions: number;
  comments: number;
  shares: number;
  viralScore: number;
  isViral?: boolean;
  isAlreadyBuffed: boolean;
  buffedLikes: number;
  queueStatus: 'QUEUED' | 'RUNNING' | null;
}

interface ScanResult {
  groupName?: string;
  sourceType?: 'PAGE' | 'GROUP';
  scannedCount?: number;
  unknownDateCount?: number;
  dateFiltered?: boolean;
  scanVia?: string | null;
  fromCache?: boolean;
  cachedAt?: string;
  items: ScannedPost[];
}

const POST_SCAN_STORAGE_KEY = 'viplike_post_scan_state_v1';

interface Props {
  workerBaseUrl: string;
  onBuffUrl: (url: string, caption?: string) => void;
  onMonitorUrl: (url: string) => void;
  onOpenQueue: () => void;
}

type Mode = 'PAGE' | 'GROUP' | 'KEYWORD';

const nf = new Intl.NumberFormat('vi-VN');

function formatPosted(p: ScannedPost): string {
  if (p.publishedAt) {
    const d = new Date(p.publishedAt);
    const day = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
    const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${day} · ${time}`;
  }
  return p.postedTime || '—';
}

export default function PostScanTab({ workerBaseUrl, onBuffUrl, onMonitorUrl, onOpenQueue }: Props) {
  const { message } = App.useApp();
  const [mode, setMode] = useState<Mode>('PAGE');
  const [targetUrl, setTargetUrl] = useState('');
  const [keyword, setKeyword] = useState('');
  const [limit, setLimit] = useState(20);
  const [dateRange, setDateRange] = useState<any[] | null>(null);
  const [sortViral, setSortViral] = useState(false);
  const [minReactions, setMinReactions] = useState<number>(0);
  const [showOptions, setShowOptions] = useState(false);
  const [vias, setVias] = useState<{ id: number | string; name: string; uid: string | null }[]>([]);
  const [viaId, setViaId] = useState<string | number | undefined>(undefined);

  const [scanning, setScanning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  const [bulkLikes, setBulkLikes] = useState(30);
  const [bulkStagger, setBulkStagger] = useState(3);
  const [bulkCustomerTag, setBulkCustomerTag] = useState('');
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<'ALL' | 'NOT_BUFFED' | 'BUFFED'>('ALL');
  const [resultSearch, setResultSearch] = useState('');
  const [mediaFilter, setMediaFilter] = useState<'ALL' | 'VIDEO' | 'IMAGE' | 'TEXT'>('ALL');
  const scanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(POST_SCAN_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.mode === 'PAGE' || saved.mode === 'GROUP' || saved.mode === 'KEYWORD') setMode(saved.mode);
      else if (saved.mode === 'LINK') setMode('PAGE');
      if (typeof saved.targetUrl === 'string') setTargetUrl(saved.targetUrl);
      if (typeof saved.keyword === 'string') setKeyword(saved.keyword);
      if (typeof saved.limit === 'number') setLimit(saved.limit);
      if (typeof saved.sortViral === 'boolean') setSortViral(saved.sortViral);
      if (typeof saved.minReactions === 'number') setMinReactions(saved.minReactions);
      if (saved.filter === 'ALL' || saved.filter === 'NOT_BUFFED' || saved.filter === 'BUFFED') setFilter(saved.filter);
      if (saved.result && Array.isArray(saved.result.items)) setResult(saved.result);
    } catch {
      // Ignore malformed session cache
    }
  }, []);

  useEffect(() => {
    try {
      const payload = {
        mode,
        targetUrl,
        keyword,
        limit,
        sortViral,
        minReactions,
        filter,
        result: result ? { ...result, items: result.items.slice(0, 100) } : null,
      };
      sessionStorage.setItem(POST_SCAN_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [mode, targetUrl, keyword, limit, sortViral, minReactions, filter, result]);

  useEffect(() => {
    axios
      .get(`${workerBaseUrl}/api/post-scan/vias`)
      .then((res) => setVias(res.data?.vias || []))
      .catch(() => setVias([]));
  }, [workerBaseUrl]);

  const cancelScan = async () => {
    if (!scanning || cancelling) return;
    setCancelling(true);
    scanAbortRef.current?.abort();
    try {
      await axios.post(`${workerBaseUrl}/api/post-scan/cancel`);
    } catch {
      // Ignore cancel endpoint errors; client abort already triggered
    } finally {
      setCancelling(false);
    }
  };

  const runScan = async (forceRefresh = false) => {
    const isLinkMode = mode === 'PAGE' || mode === 'GROUP';
    if (isLinkMode && !targetUrl.trim()) {
      message.warning(mode === 'GROUP' ? 'Dán link hoặc ID Group cần quét' : 'Dán link hoặc ID Fanpage cần quét');
      return;
    }
    if (mode === 'KEYWORD' && !keyword.trim()) {
      message.warning('Nhập từ khóa cần tìm');
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScanning(true);
    setCancelling(false);
    setScanError(null);
    setSelectedKeys([]);
    try {
      const res = await axios.post(
        `${workerBaseUrl}/api/post-scan`,
        {
          targetUrl: isLinkMode ? targetUrl.trim() : '',
          sourceType: isLinkMode ? mode : undefined,
          keyword: mode === 'KEYWORD' ? keyword.trim() : isLinkMode && keyword.trim() ? keyword.trim() : '',
          limit,
          dateFrom: dateRange?.[0] ? dateRange[0].format('YYYY-MM-DD') : null,
          dateTo: dateRange?.[1] ? dateRange[1].format('YYYY-MM-DD') : null,
          sortViral,
          minReactions,
          viaId,
          forceRefresh,
        },
        { timeout: 10 * 60 * 1000, signal: controller.signal }
      );
      if (res.data?.success) {
        setResult({ ...res.data, items: res.data.items || [] });
        if (!res.data.items?.length) setScanError('Quét xong nhưng không thấy bài nào khớp điều kiện.');
      } else {
        setScanError(res.data?.error || 'Quét thất bại');
      }
    } catch (err: any) {
      if (axios.isCancel(err) || err.name === 'CanceledError' || err.code === 'ERR_CANCELED') {
        setScanError('Đã hủy lượt quét.');
      } else {
        setScanError(err.response?.data?.error || err.message);
      }
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
      setScanning(false);
      setCancelling(false);
    }
  };

  const addSelectedToQueue = async () => {
    const urls = (result?.items || []).filter((p) => selectedKeys.includes(p.normalizedUrl)).map((p) => p.url);
    if (!urls.length) return;
    setAdding(true);
    try {
      const res = await axios.post(`${workerBaseUrl}/api/buff-queue/batch-add`, {
        urls,
        targetLikes: bulkLikes,
        reactionType: 'RANDOM_POSITIVE',
        delayMinutes: 0,
        staggerMinutes: bulkStagger,
        customerTag: bulkCustomerTag.trim(),
      });
      if (res.data?.success) {
        const added = res.data.added?.length ?? urls.length;
        const skipped = res.data.skipped?.length || 0;
        message.success(`Đã thêm ${added} bài vào hàng đợi${skipped ? `, bỏ qua ${skipped} bài đã buff` : ''}.`);
        setResult((prev) =>
          prev
            ? { ...prev, items: prev.items.map((p) => (selectedKeys.includes(p.normalizedUrl) && !p.isAlreadyBuffed ? { ...p, queueStatus: 'QUEUED' } : p)) }
            : prev
        );
        setSelectedKeys([]);
      } else {
        message.error(res.data?.error || 'Không thêm được vào hàng đợi');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message);
    } finally {
      setAdding(false);
    }
  };

  const selectTopUnbuffed = (count: number) => {
    const candidates = items
      .filter((p) => !p.isAlreadyBuffed && !p.queueStatus)
      .sort((a, b) => (b.viralScore || 0) - (a.viralScore || 0))
      .slice(0, count);
    if (!candidates.length) {
      message.info('Không có bài chưa buff nào khớp bộ lọc.');
      return;
    }
    setSelectedKeys(candidates.map((p) => p.normalizedUrl));
    message.success(`Đã chọn ${candidates.length} bài chưa buff tương tác cao nhất.`);
  };

  const selectAllUnbuffed = () => {
    const candidates = items.filter((p) => !p.isAlreadyBuffed && !p.queueStatus);
    if (!candidates.length) {
      message.info('Không có bài chưa buff nào khớp bộ lọc.');
      return;
    }
    setSelectedKeys(candidates.map((p) => p.normalizedUrl));
    message.success(`Đã chọn toàn bộ ${candidates.length} bài mới chưa buff!`);
  };

  const exportScanCsv = () => {
    const list = items;
    if (!list.length) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const headers = ['Tác giả', 'Nội dung', 'Đăng lúc', 'Cảm xúc', 'Bình luận', 'Chia sẻ', 'Điểm viral', 'Trạng thái', 'Đã buff like', 'Link'];
    const rows = list.map((p) => {
      const status = p.queueStatus === 'RUNNING'
        ? 'Đang buff'
        : p.queueStatus === 'QUEUED'
        ? 'Trong hàng đợi'
        : p.isAlreadyBuffed
        ? 'Đã buff'
        : 'Chưa buff';
      return [
        p.author || '',
        p.caption || '',
        formatPosted(p),
        p.reactions ?? 0,
        p.comments ?? 0,
        p.shares ?? 0,
        p.viralScore ?? 0,
        status,
        p.buffedLikes ?? 0,
        p.url,
      ].map(esc).join(',');
    });
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quet-bai-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`Đã xuất ${list.length} bài ra file CSV.`);
  };

  const items = useMemo(() => {
    let list = result?.items || [];
    if (filter === 'NOT_BUFFED') list = list.filter((p) => !p.isAlreadyBuffed && !p.queueStatus);
    else if (filter === 'BUFFED') list = list.filter((p) => p.isAlreadyBuffed || p.queueStatus);
    if (mediaFilter !== 'ALL') {
      list = list.filter((p) => (p.mediaType || 'TEXT') === mediaFilter);
    }
    const q = resultSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          (p.caption || '').toLowerCase().includes(q) ||
          (p.author || '').toLowerCase().includes(q) ||
          (p.url || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [result, filter, mediaFilter, resultSearch]);

  const totals = useMemo(() => {
    const list = result?.items || [];
    return {
      all: list.length,
      notBuffed: list.filter((p) => !p.isAlreadyBuffed && !p.queueStatus).length,
      buffed: list.filter((p) => p.isAlreadyBuffed || p.queueStatus).length,
    };
  }, [result]);

  const columns: ColumnsType<ScannedPost> = [
    {
      title: 'Bài viết',
      key: 'post',
      render: (_, p) => (
        <div className="flex gap-3 min-w-0">
          {p.previewCover ? (
            <img src={p.previewCover} alt="" className="w-14 h-14 rounded-md object-cover shrink-0 bg-slate-800" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <div className="w-14 h-14 rounded-md shrink-0 bg-slate-800/70 flex items-center justify-center text-[10px] text-slate-500">
              {p.mediaType === 'VIDEO' ? 'Video' : 'Chữ'}
            </div>
          )}
          <div className="min-w-0">
            <Tooltip title={<span className="whitespace-pre-line">{p.caption}</span>} placement="topLeft">
              <div className="text-[13px] text-slate-200 line-clamp-2 whitespace-pre-line">{p.caption}</div>
            </Tooltip>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
              {p.author ? `${p.author} · ` : ''}
              <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
                Mở bài
              </a>
              {p.isViral && <span className="ml-1.5 text-amber-300">🔥 Viral</span>}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: 'Đăng lúc',
      key: 'posted',
      width: 118,
      sorter: (a, b) => new Date(a.publishedAt || 0).getTime() - new Date(b.publishedAt || 0).getTime(),
      // Default: newest posts on top (the main use is checking a Fanpage's latest posts); viral mode keeps the server order
      defaultSortOrder: sortViral ? undefined : 'descend',
      render: (_, p) => <span className="text-xs text-slate-300 whitespace-nowrap tabular-nums">{formatPosted(p)}</span>,
    },
    {
      title: (
        <Tooltip title="Cảm xúc · Bình luận · Chia sẻ">
          <span>Tương tác</span>
        </Tooltip>
      ),
      key: 'engagement',
      width: 168,
      sorter: (a, b) => a.viralScore - b.viralScore,
      render: (_, p) => (
        <div className="inline-flex items-center gap-3 text-xs tabular-nums whitespace-nowrap">
          <span className={`inline-flex items-center gap-1 ${p.reactions > 0 ? 'text-slate-100 font-medium' : 'text-slate-500'}`} title="Cảm xúc">
            <LikeOutlined className={p.reactions > 0 ? 'text-sky-400' : 'text-slate-600'} />
            <span>{nf.format(p.reactions)}</span>
          </span>
          <span className={`inline-flex items-center gap-1 ${p.comments > 0 ? 'text-slate-100 font-medium' : 'text-slate-500'}`} title="Bình luận">
            <CommentOutlined className={p.comments > 0 ? 'text-emerald-400' : 'text-slate-600'} />
            <span>{nf.format(p.comments)}</span>
          </span>
          <span className={`inline-flex items-center gap-1 ${p.shares > 0 ? 'text-slate-100 font-medium' : 'text-slate-500'}`} title="Chia sẻ">
            <ShareAltOutlined className={p.shares > 0 ? 'text-amber-400' : 'text-slate-600'} />
            <span>{nf.format(p.shares)}</span>
          </span>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 130,
      render: (_, p) =>
        p.queueStatus === 'RUNNING' ? (
          <Badge status="processing" text={<span className="text-xs text-slate-300 whitespace-nowrap">Đang buff</span>} />
        ) : p.queueStatus === 'QUEUED' ? (
          <Badge status="warning" text={<span className="text-xs text-slate-300 whitespace-nowrap">Trong hàng đợi</span>} />
        ) : p.isAlreadyBuffed ? (
          <Badge status="success" text={<span className="text-xs text-slate-300 whitespace-nowrap">Đã buff {nf.format(p.buffedLikes)}</span>} />
        ) : (
          <Badge status="default" text={<span className="text-xs text-slate-400 whitespace-nowrap">Chưa buff</span>} />
        ),
    },
    {
      title: '',
      key: 'actions',
      width: 100,
      align: 'right',
      render: (_, p) => (
        <Space size={4}>
          <Tooltip title="Nạp bài (kèm nội dung cho AI Seeding) vào form Tạo mới để buff">
            <Button size="small" icon={<ThunderboltOutlined />} onClick={() => onBuffUrl(p.url, p.caption)}>
              Buff
            </Button>
          </Tooltip>
          <Tooltip title="Mở trên Facebook">
            <Button size="small" type="text" icon={<ExportOutlined />} href={p.url} target="_blank" aria-label="Mở trên Facebook" />
          </Tooltip>
        </Space>
      ),
    },
  ];

  const activeOptionCount =
    (limit !== 20 ? 1 : 0) +
    (dateRange && (dateRange[0] || dateRange[1]) ? 1 : 0) +
    (minReactions > 0 ? 1 : 0) +
    (sortViral ? 1 : 0) +
    (mode !== 'KEYWORD' && keyword.trim() ? 1 : 0) +
    (viaId !== undefined && viaId !== null ? 1 : 0);
  const showResults = scanning || Boolean(result);

  return (
    <div className="space-y-4">
      <div className="app-surface p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2">
          <Segmented<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'PAGE', label: 'Fanpage' },
              { value: 'GROUP', label: 'Group' },
              { value: 'KEYWORD', label: 'Từ khóa' },
            ]}
          />
          {mode !== 'KEYWORD' ? (
            <Input
              allowClear
              placeholder={
                mode === 'GROUP'
                  ? 'Dán link Group hoặc ID nhóm (vd: facebook.com/groups/...)'
                  : 'Dán link Fanpage hoặc ID trang (vd: facebook.com/tenpage)'
              }
              value={targetUrl}
              onChange={(e) => {
                const v = e.target.value;
                setTargetUrl(v);
                if (/facebook\.com\/groups\//i.test(v)) setMode('GROUP');
                else if (/facebook\.com\//i.test(v) && !/\/groups\//i.test(v) && mode === 'GROUP') setMode('PAGE');
              }}
              onPressEnter={() => runScan(false)}
            />
          ) : (
            <Input allowClear placeholder="VD: áo polo nam, nhà đất Thủ Đức..." value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={() => runScan(false)} />
          )}
          <Button
            type="text"
            onClick={() => setShowOptions((v) => !v)}
            className={showOptions || activeOptionCount ? '!text-slate-100' : '!text-slate-400'}
          >
            Tùy chọn{activeOptionCount ? ` · ${activeOptionCount}` : ''}
          </Button>
          <Button type="primary" icon={<SearchOutlined />} loading={scanning} onClick={() => runScan(false)}>
            Quét
          </Button>
          {scanning && (
            <Button danger icon={<StopOutlined />} loading={cancelling} onClick={cancelScan}>
              Hủy quét
            </Button>
          )}
        </div>

        {showOptions && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400 pt-3 border-t border-white/[0.06]">
          <span className="flex items-center gap-2">
            Số bài
            <Select
              size="small"
              value={limit}
              onChange={setLimit}
              style={{ width: 80 }}
              options={[10, 20, 50, 100].map((n) => ({ value: n, label: String(n) }))}
            />
          </span>
          <span className="flex items-center gap-2">
            Ngày đăng
            <DatePicker.RangePicker size="small" format="DD/MM/YYYY" value={dateRange as any} onChange={(v) => setDateRange(v as any)} allowEmpty={[true, true]} placeholder={['Từ ngày', 'Đến ngày']} />
          </span>
          <span className="flex items-center gap-2">
            Tối thiểu
            <InputNumber size="small" min={0} value={minReactions} onChange={(v) => setMinReactions(Number(v) || 0)} style={{ width: 80 }} />
            cảm xúc
          </span>
          <span className="flex items-center gap-2">
            <Switch size="small" checked={sortViral} onChange={setSortViral} />
            Xếp theo độ viral
          </span>
          {mode !== 'KEYWORD' && (
            <span className="flex items-center gap-2">
              Lọc chữ
              <Input size="small" allowClear placeholder="không bắt buộc" value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 140 }} />
            </span>
          )}
          <span className="flex items-center gap-2">
            Quét bằng
            <Select
              size="small"
              value={viaId}
              onChange={setViaId}
              placeholder={vias.length ? 'Via đầu tiên' : 'Chưa có Via live'}
              allowClear
              style={{ width: 190 }}
              options={vias.map((v) => ({ value: v.id, label: `${v.name}${v.uid ? ` (${v.uid})` : ''}` }))}
            />
          </span>
        </div>
        )}

        {!showResults && !scanError && vias.length > 0 && (
          <p className="text-xs text-slate-500 m-0">
            Dán link Fanpage, Group hoặc gõ từ khóa rồi bấm Quét. Chỉ đọc bài, không tương tác.
          </p>
        )}

        {scanning && <div className="text-xs text-slate-400">Đang quét bài viết từ Facebook...</div>}
        {!scanning && scanError && (
          <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">{scanError}</div>
        )}
        {!scanning && vias.length === 0 && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
            Chưa có Via nào còn sống. Vào "Via &amp; Fanpage" thêm Via trước khi quét.
          </div>
        )}
      </div>

      {showResults && (
      <div className="app-surface overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/80">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-100 truncate">
              {result ? result.groupName || 'Kết quả quét' : 'Kết quả quét'}
            </div>
            {result && (
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                <span>
                  {result.sourceType === 'PAGE' ? 'Fanpage' : result.sourceType === 'GROUP' ? 'Group' : 'Tìm kiếm'} · đã đọc {result.scannedCount ?? result.items.length} bài
                  {result.scanVia ? ` · quét bằng ${result.scanVia}` : ''}
                  {result.dateFiltered && result.unknownDateCount ? ` · ${result.unknownDateCount} bài không rõ ngày` : ''}
                </span>
                {result.fromCache && (
                  <>
                    <Tag color="cyan" className="m-0 text-[10px] leading-tight">
                      Cache nhanh
                    </Tag>
                    <Button size="small" type="link" icon={<ReloadOutlined />} className="px-1 h-auto text-[11px]" disabled={scanning} onClick={() => runScan(true)}>
                      Quét mới
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
          <Space wrap size={8}>
            {result && (
              <>
                <Input
                  size="small"
                  allowClear
                  prefix={<SearchOutlined className="text-slate-500" />}
                  placeholder="Lọc nhanh kết quả..."
                  value={resultSearch}
                  onChange={(e) => setResultSearch(e.target.value)}
                  style={{ width: 165 }}
                />
                <Select
                  size="small"
                  value={mediaFilter}
                  onChange={setMediaFilter}
                  style={{ width: 115 }}
                  options={[
                    { value: 'ALL', label: 'Mọi loại bài' },
                    { value: 'VIDEO', label: 'Video / Reel' },
                    { value: 'IMAGE', label: 'Ảnh' },
                    { value: 'TEXT', label: 'Bài chữ' },
                  ]}
                />
                <Segmented
                  size="small"
                  value={filter}
                  onChange={(v) => setFilter(v as any)}
                  options={[
                    { value: 'ALL', label: `Tất cả ${totals.all}` },
                    { value: 'NOT_BUFFED', label: `Chưa buff ${totals.notBuffed}` },
                    { value: 'BUFFED', label: `Đã buff / chờ ${totals.buffed}` },
                  ]}
                />
              </>
            )}
            {result && totals.notBuffed > 0 && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'all', label: `Chọn tất cả bài chưa buff (${items.filter((p) => !p.isAlreadyBuffed && !p.queueStatus).length})`, onClick: selectAllUnbuffed },
                    { type: 'divider' },
                    ...[5, 10, 20].map((n) => ({
                      key: String(n),
                      label: `Top ${n} bài chưa buff viral nhất`,
                      onClick: () => selectTopUnbuffed(n),
                    })),
                  ],
                }}
              >
                <Button size="small" icon={<CheckSquareOutlined />}>
                  Chọn nhanh
                </Button>
              </Dropdown>
            )}
            {items.length > 0 && (
              <Button size="small" icon={<DownloadOutlined />} onClick={exportScanCsv}>
                Xuất CSV
              </Button>
            )}
            {mode !== 'KEYWORD' && targetUrl.trim() && result && (
              <Tooltip title="Tạo monitor để tự buff bài mới của trang này">
                <Button size="small" icon={<AimOutlined />} onClick={() => onMonitorUrl(targetUrl.trim())}>
                  Theo dõi
                </Button>
              </Tooltip>
            )}
          </Space>
        </div>

        {selectedKeys.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-slate-800/80 bg-cyan-500/5 text-xs text-slate-300">
            Đã chọn <b>{selectedKeys.length}</b> bài · mỗi bài
            <Select
              size="small"
              value={bulkLikes}
              onChange={setBulkLikes}
              style={{ width: 95 }}
              options={[20, 30, 50, 100, 200].map((n) => ({ value: n, label: `${n} like` }))}
            />
            <span>giãn cách</span>
            <Select
              size="small"
              value={bulkStagger}
              onChange={setBulkStagger}
              style={{ width: 92 }}
              options={[0, 1, 2, 3, 5, 10].map((m) => ({ value: m, label: m === 0 ? 'Liên tiếp' : `${m} phút` }))}
            />
            <Input
              size="small"
              allowClear
              maxLength={60}
              placeholder="Nhãn khách hàng..."
              value={bulkCustomerTag}
              onChange={(e) => setBulkCustomerTag(e.target.value)}
              style={{ width: 145 }}
            />
            <Button size="small" type="primary" icon={<PlusOutlined />} loading={adding} onClick={addSelectedToQueue}>
              Thêm vào hàng đợi
            </Button>
            <Button size="small" type="link" onClick={onOpenQueue}>
              Xem hàng đợi
            </Button>
          </div>
        )}

        <Table<ScannedPost>
          rowKey="normalizedUrl"
          size="middle"
          columns={columns}
          dataSource={items}
          scroll={{ x: 760 }}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            onChange: setSelectedKeys,
            getCheckboxProps: (p) => ({ disabled: Boolean(p.queueStatus) }),
          }}
          pagination={items.length > 20 ? { pageSize: 20, showTotal: (t) => `${t} bài` } : false}
          locale={{
            emptyText: (
              <div className="py-10">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    <span className="text-slate-400 text-xs">{result ? 'Không có bài nào khớp bộ lọc' : 'Nhập link hoặc từ khóa rồi bấm Quét'}</span>
                  }
                />
              </div>
            ),
          }}
        />
      </div>
      )}
    </div>
  );
}
