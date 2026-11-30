import { useCallback, useEffect, useState } from 'react';
import { App, Button, DatePicker, Empty, Select, Spin, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CopyOutlined, DownloadOutlined, ExportOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import api from '../../../config/axios';

interface DailyBucket {
  dateKey: string;
  label: string;
  dayName: string;
  postsCount: number;
  runs: number;
  successLikes: number;
  alreadyLiked: number;
  failed: number;
  comments: number;
}

interface WeeklyPostRow {
  url: string;
  normalizedUrl: string;
  runs: number;
  successLikes: number;
  alreadyLiked: number;
  failed: number;
  comments: number;
  reactionType: string;
  customerTag?: string;
  lastBuffedAt: string;
}

interface WeeklyReportData {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  activeCustomerTag?: string | null;
  customerTags?: string[];
  summary: {
    totalPosts: number;
    totalRuns: number;
    totalSuccessLikes: number;
    totalAlreadyLiked: number;
    totalFailed: number;
    totalComments: number;
    avgLikesPerPost: number;
    successRate: number;
  };
  daily: DailyBucket[];
  posts: WeeklyPostRow[];
}

const nf = new Intl.NumberFormat('vi-VN');

export default function WeeklyReportPanel() {
  const { message } = App.useApp();
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [customerTagFilter, setCustomerTagFilter] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<WeeklyReportData | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = selectedDate ? { date: selectedDate } : { weekOffset };
      if (customerTagFilter) params.customerTag = customerTagFilter;
      const res = await api.get('/buff-reports/weekly', { params });
      if (res.data?.success) {
        setReport(res.data);
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Không tải được báo cáo tuần');
    } finally {
      setLoading(false);
    }
  }, [weekOffset, selectedDate, customerTagFilter, message]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const copySummary = () => {
    if (!report) return;
    const s = report.summary;
    const tagPart = report.activeCustomerTag ? ` · Khách: ${report.activeCustomerTag}` : '';
    const lines = [
      `📊 BÁO CÁO BUFF TUẦN (${report.weekLabel}${tagPart})`,
      `• Số bài đã buff: ${nf.format(s.totalPosts)} bài (${nf.format(s.totalRuns)} lượt chạy)`,
      `• Tổng like thành công: ${nf.format(s.totalSuccessLikes)} like (TB ${nf.format(s.avgLikesPerPost)} like/bài)`,
      s.totalComments > 0 ? `• Bình luận: ${nf.format(s.totalComments)}` : null,
      `• Tỷ lệ thành công: ${s.successRate}%`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n'));
    message.success('Đã sao chép báo cáo tuần!');
  };

  const exportCsv = () => {
    if (!report || !report.posts.length) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tuần', 'Khách hàng', 'Link bài', 'Lượt chạy', 'Like thành công', 'Đã like trước', 'Lỗi', 'Bình luận', 'Lần buff cuối'];
    const rows = report.posts.map((p) =>
      [
        report.weekLabel,
        p.customerTag || '',
        p.url,
        p.runs,
        p.successLikes,
        p.alreadyLiked,
        p.failed,
        p.comments,
        new Date(p.lastBuffedAt).toLocaleString('vi-VN', { hour12: false }),
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bao_cao_tuan_${report.weekStart}_${report.weekEnd}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`Đã xuất ${report.posts.length} bài ra CSV.`);
  };

  const maxDayLikes = Math.max(1, ...(report?.daily || []).map((d) => d.successLikes + d.failed));

  const columns: ColumnsType<WeeklyPostRow> = [
    {
      title: 'Bài viết',
      dataIndex: 'url',
      key: 'url',
      render: (url: string, r) => (
        <div className="flex items-center gap-2 min-w-0">
          {r.customerTag && (
            <Tag color="cyan" className="!m-0 text-[10px] shrink-0">
              {r.customerTag}
            </Tag>
          )}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-sky-400 hover:underline font-mono inline-flex items-center gap-1 max-w-[320px] truncate"
            title={url}
          >
            <span className="truncate">{url.replace(/^https?:\/\/(www\.)?facebook\.com\/?/i, 'fb.com/')}</span>
            <ExportOutlined className="text-[10px] shrink-0" />
          </a>
        </div>
      ),
    },
    {
      title: 'Lượt chạy',
      dataIndex: 'runs',
      key: 'runs',
      width: 95,
      align: 'center',
      render: (v: number) => <span className="text-xs text-slate-300 tabular-nums">{v}</span>,
    },
    {
      title: 'Like thành công',
      dataIndex: 'successLikes',
      key: 'successLikes',
      width: 130,
      sorter: (a, b) => a.successLikes - b.successLikes,
      render: (v: number, r) => (
        <span className="text-xs font-semibold text-emerald-400 tabular-nums">
          {nf.format(v)}
          {r.failed > 0 && <span className="text-rose-400 font-normal ml-1.5">(-{r.failed})</span>}
        </span>
      ),
    },
    {
      title: 'Bình luận',
      dataIndex: 'comments',
      key: 'comments',
      width: 95,
      align: 'center',
      render: (v: number) => <span className="text-xs text-slate-300 tabular-nums">{v > 0 ? nf.format(v) : '—'}</span>,
    },
    {
      title: 'Lần cuối',
      dataIndex: 'lastBuffedAt',
      key: 'lastBuffedAt',
      width: 135,
      render: (iso: string) => (
        <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
          {new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hour12: false })}
        </span>
      ),
    },
  ];

  const s = report?.summary;

  return (
    <div className="space-y-4">
      {/* Week Picker Bar */}
      <div className="app-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="small"
            icon={<LeftOutlined />}
            onClick={() => {
              setSelectedDate(null);
              setWeekOffset((w) => w - 1);
            }}
          >
            Tuần trước
          </Button>
          <Tag color="blue" className="!m-0 px-3 py-1 text-xs font-semibold">
            Tuần {report?.weekLabel || '...'}
          </Tag>
          <Button
            size="small"
            disabled={!selectedDate && weekOffset >= 0}
            onClick={() => {
              setSelectedDate(null);
              setWeekOffset((w) => Math.min(0, w + 1));
            }}
          >
            Tuần sau <RightOutlined />
          </Button>
          {(selectedDate !== null || weekOffset !== 0) && (
            <Button
              size="small"
              type="link"
              onClick={() => {
                setSelectedDate(null);
                setWeekOffset(0);
              }}
              className="!px-1 text-xs"
            >
              Về tuần này
            </Button>
          )}
          <DatePicker
            size="small"
            picker="week"
            placeholder="Chọn tuần..."
            onChange={(d) => setSelectedDate(d ? d.format('YYYY-MM-DD') : null)}
            allowClear
          />
          {((report?.customerTags && report.customerTags.length > 0) || customerTagFilter) && (
            <Select
              size="small"
              allowClear
              placeholder="Lọc theo khách hàng..."
              value={customerTagFilter || undefined}
              onChange={(v) => setCustomerTagFilter(v || '')}
              style={{ minWidth: 165 }}
              options={(report?.customerTags || []).map((t) => ({ value: t, label: t }))}
            />
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button size="small" icon={<CopyOutlined />} disabled={!report} onClick={copySummary}>
            Copy báo cáo
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={!report?.posts.length} onClick={exportCsv}>
            Xuất CSV tuần
          </Button>
        </div>
      </div>

      {loading && !report ? (
        <div className="py-12 flex justify-center">
          <Spin />
        </div>
      ) : s ? (
        <>
          {/* 4 Weekly Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="app-surface p-3.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">Số bài đã buff</div>
              <div className="text-2xl font-bold text-slate-50 mt-1 tabular-nums">{nf.format(s.totalPosts)} bài</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{nf.format(s.totalRuns)} lượt chạy</div>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
              <div className="text-[11px] font-semibold text-emerald-400 uppercase">Like thành công</div>
              <div className="text-2xl font-bold text-emerald-300 mt-1 tabular-nums">{nf.format(s.totalSuccessLikes)}</div>
              <div className="text-[11px] text-emerald-300/70 mt-0.5 tabular-nums">TB {nf.format(s.avgLikesPerPost)} like/bài</div>
            </div>
            <div className="app-surface p-3.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">Bình luận · Trùng</div>
              <div className="text-2xl font-bold text-sky-300 mt-1 tabular-nums">{nf.format(s.totalComments)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{nf.format(s.totalAlreadyLiked)} đã like trước</div>
            </div>
            <div className="app-surface p-3.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">Tỷ lệ thành công</div>
              <div className="text-2xl font-bold text-slate-100 mt-1 tabular-nums">{s.successRate}%</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{nf.format(s.totalFailed)} lượt lỗi</div>
            </div>
          </div>

          {/* Daily Mon–Sun Breakdown */}
          <div className="app-surface p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-200">Chi tiết theo từng ngày trong tuần (T2 → CN)</div>
            <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
              {report!.daily.map((d) => {
                const total = d.successLikes + d.failed;
                const hPct = total > 0 ? Math.max(14, Math.round((total / maxDayLikes) * 100)) : 6;
                const okPct = total > 0 ? Math.round((d.successLikes / total) * 100) : 100;
                return (
                  <Tooltip
                    key={d.dateKey}
                    title={`${d.dayName} (${d.label}): ${nf.format(d.successLikes)} like cho ${d.postsCount} bài${d.failed > 0 ? ` · ${d.failed} lỗi` : ''}`}
                  >
                    <div className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="text-[10px] font-mono text-emerald-300 tabular-nums h-3.5">
                        {d.successLikes > 0 ? nf.format(d.successLikes) : ''}
                      </div>
                      <div className="w-full max-w-[36px] flex-1 flex items-end justify-center bg-white/[0.03] rounded-md overflow-hidden">
                        <div
                          className="w-full rounded-t-sm transition-all"
                          style={{
                            height: `${hPct}%`,
                            background:
                              total === 0
                                ? 'rgba(148,163,184,0.14)'
                                : `linear-gradient(to top, rgba(16,185,129,0.85) ${okPct}%, rgba(244,63,94,0.75) ${okPct}%)`,
                          }}
                        />
                      </div>
                      <div className="text-[11px] font-medium text-slate-300 leading-none">{d.dayName}</div>
                      <div className="text-[10px] text-slate-500 leading-none tabular-nums">
                        {d.postsCount > 0 ? `${d.postsCount} bài` : d.label}
                      </div>
                    </div>
                  </Tooltip>
                );
              })}
            </div>
          </div>

          {/* Per-Post List */}
          <div className="app-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Danh sách bài viết đã buff trong tuần ({report!.posts.length})
              </span>
            </div>
            <Table<WeeklyPostRow>
              rowKey="normalizedUrl"
              size="small"
              loading={loading}
              columns={columns}
              dataSource={report!.posts}
              scroll={{ x: 640 }}
              pagination={report!.posts.length > 10 ? { pageSize: 10, showTotal: (t) => `${t} bài` } : false}
              locale={{
                emptyText: (
                  <div className="py-8">
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span className="text-xs text-slate-400">Tuần này chưa có bài nào được buff</span>} />
                  </div>
                ),
              }}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
