import React from 'react';
import { Modal } from 'antd';

const nf = new Intl.NumberFormat('vi-VN');

/** Today's likes left, per Via, and the Pages that were taken out because they failed */
const CapacityModal: React.FC<{ open: boolean; onClose: () => void; overview: any }> = ({ open, onClose, overview }) => {
  const stats = overview
    ? [
        { label: 'Còn lại', value: nf.format(overview.remainingDailyActions ?? 0) },
        { label: 'Đã dùng', value: nf.format(overview.usedDailyActions ?? 0) },
        { label: 'Page hết lượt', value: nf.format(overview.exhaustedPagesCount ?? 0) },
        { label: 'Page lỗi', value: nf.format(overview.totalQuarantinedPages ?? 0) },
      ]
    : [];

  return (
    <Modal open={open} onCancel={onClose} title="Lượt hôm nay" footer={null} width={620} centered>
      {!overview ? (
        <div className="py-10 text-center text-sm text-slate-400">Chưa có số liệu</div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-3">
            {stats.map((s) => (
              <div key={s.label} className="rounded-2xl bg-white/10 p-3.5">
                <div className="text-[13px] text-slate-300">{s.label}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-white">{s.value}</div>
              </div>
            ))}
          </div>
          <ul className="m-0 mt-5 max-h-[50vh] list-none divide-y divide-white/10 overflow-y-auto p-0 pr-2">
            {(overview.vias || []).map((v: any) => {
              const share = v.dailyCapacity ? (v.usedActionsToday || 0) / v.dailyCapacity : 0;
              const broken: any[] = v.quarantinedDetails || [];
              return (
                <li key={v.uid} className="py-3">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-white">{v.displayName || v.viaName || v.uid}</span>
                    <span className="shrink-0 tabular-nums text-slate-300">
                      còn {nf.format(v.remainingActionsToday ?? 0)} · {nf.format(v.usablePages ?? 0)} Page
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-[#338ced]" style={{ width: `${Math.min(100, share * 100)}%` }} />
                  </div>
                  {broken.length > 0 && (
                    <details className="mt-2 text-[13px] text-amber-300">
                      <summary className="cursor-pointer">{v.quarantinedPages} Page lỗi</summary>
                      <ul className="m-0 mt-1.5 list-none space-y-1 p-0 text-slate-300">
                        {broken.map((p) => (
                          <li key={p.pageId} className="flex justify-between gap-3">
                            <span className="truncate" title={p.pageId}>{p.pageName}</span>
                            <span className="max-w-[55%] shrink-0 truncate text-slate-400" title={p.reason}>{p.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Modal>
  );
};

export default CapacityModal;
