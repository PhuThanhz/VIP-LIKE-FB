import { countOutcomes, type Outcome } from '../runCounts';

export function RunBreakdown({ rows, start }: { rows: Outcome[]; start?: string }) {
  const groups = new Map<string, Outcome[]>();
  for (const row of rows) {
    const key = row.runStartedAt || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  if (start && !groups.has(start)) groups.set(start, []);
  return <div className="space-y-1 text-xs">
    {[...groups].reverse().map(([key, items]) => {
      const c = countOutcomes(items);
      return <div key={key} className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-slate-900/70 px-3 py-2 text-slate-300">
        <strong>{!key ? 'Dữ liệu cũ' : (key === start ? 'Lần mới nhất · ' : '') + new Date(key).toLocaleString('vi-VN')}</strong>
        <span className="text-emerald-400">{c.success} thành công</span>
        <span>{c.alreadyLiked} đã thích trước</span>
        <span className="text-rose-400">{c.failed} lỗi</span>
        <span className="text-amber-300">{c.skipped} bỏ qua</span>
        {c.unverified > 0 && <span>{c.unverified} chưa xác minh</span>}
      </div>;
    })}
  </div>;
}
