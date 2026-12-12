import React, { memo } from 'react';
import { Checkbox } from 'antd';
import type { PageCardItemProps } from '../types';
import { getAvatarGradient, getInitials, isDeadViaStatus } from '../utils';

export type { PageCardItemProps };

export const PageCardItem = memo<PageCardItemProps>(({
  page,
  isChecked,
  isAlreadyLiked,
  cleanName,
  avatarUrl,
  actorMode,
  selectedAccountId,
  onToggle,
}) => {
  const dead = isDeadViaStatus(page.viaStatus);
  const showVia = actorMode !== 'VIAS' && page.viaName && selectedAccountId === 'ALL_VIAS';
  return (
    <div
      onClick={() => onToggle(page.id)}
      title={`${cleanName} · ID ${page.id}`}
      className={`px-2.5 py-2 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors ${
        isChecked ? 'bg-[#0a84ff]/15' : 'hover:bg-white/[0.04]'
      }`}
    >
      <Checkbox
        checked={isChecked}
        onClick={(e) => e.stopPropagation()}
        onChange={() => onToggle(page.id)}
      />
      <div className="relative w-7 h-7 shrink-0 rounded-full overflow-hidden bg-slate-800 flex items-center justify-center">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={cleanName}
            loading="lazy"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.target as HTMLElement).style.display = 'none';
              const fallback = (e.target as HTMLElement).nextElementSibling as HTMLElement;
              if (fallback) fallback.classList.remove('hidden');
            }}
          />
        ) : null}
        <div
          className={`w-full h-full text-on-accent font-semibold text-[10px] items-center justify-center ${
            actorMode === 'VIAS' ? 'bg-emerald-600' : getAvatarGradient(cleanName)
          } ${avatarUrl ? 'hidden' : 'flex'}`}
        >
          {getInitials(cleanName)}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className={`text-[13px] truncate ${isChecked ? 'text-white' : 'text-slate-200'}`}>{cleanName}</div>
        <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
          {dead && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />}
          <span className="truncate">
            {[
              showVia ? page.viaName : actorMode === 'VIAS' ? 'Tài khoản cá nhân' : null,
              dead ? 'Cookie hết hạn' : null,
              isAlreadyLiked ? 'Đã like' : null,
            ]
              .filter(Boolean)
              .join(' · ') || page.id}
          </span>
        </div>
      </div>
    </div>
  );
});

export default PageCardItem;
