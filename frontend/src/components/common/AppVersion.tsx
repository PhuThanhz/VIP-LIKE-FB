import { useEffect, useState } from 'react';
import { Tooltip } from 'antd';
import dayjs from 'dayjs';
import { isTauri } from '../../utils/tauriBridge';

interface AppVersionProps {
  compact?: boolean;
  className?: string;
}

/**
 * Version number + build time, shown at the bottom of the menu so you can tell whether the user's machine is up to date.
 * Desktop: reads the installed version (getVersion) and asks the updater whether a newer one exists.
 */
export default function AppVersion({ compact = false, className = '' }: AppVersionProps) {
  const [version, setVersion] = useState<string>(
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'
  );
  const [latest, setLatest] = useState<string | null>(null);
  const builtAt = typeof __BUILD_TIME__ !== 'undefined' ? dayjs(__BUILD_TIME__) : null;

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;

    (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const v = await getVersion();
        if (!cancelled && v) setVersion(v);
      } catch {
        // Keep the default __APP_VERSION__
      }

      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (!cancelled && update && update.available) {
          setLatest(update.version);
        }
      } catch {
        // No network / updater not configured
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const label = version === 'dev' ? 'Bản dev' : `v${version}`;
  const tip = [
    `Phiên bản ${version}`,
    builtAt && builtAt.isValid() ? `Build lúc ${builtAt.format('HH:mm DD/MM/YYYY')}` : null,
    latest
      ? `Đã có phiên bản ${latest} — mở lại app hoặc bấm cập nhật`
      : isTauri()
      ? 'Bạn đang dùng phiên bản mới nhất'
      : 'Chế độ trình duyệt web',
  ]
    .filter(Boolean)
    .join('\n');

  const openUpdate = () => window.dispatchEvent(new Event('viplike:open-update'));

  if (compact) {
    return (
      <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{tip}</span>} placement="right">
        <button
          type="button"
          onClick={latest ? openUpdate : undefined}
          className={`relative flex flex-col items-center justify-center py-2 w-full ${latest ? 'cursor-pointer' : 'cursor-default'} ${className}`}
        >
          <span className="text-[11px] font-mono font-bold text-white bg-white/[0.1] px-2 py-1 rounded-full border border-white/[0.18]">
            {label}
          </span>
          {latest && (
            <span className="absolute top-1 right-2 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400"></span>
            </span>
          )}
        </button>
      </Tooltip>
    );
  }

  return (
    <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{tip}</span>} placement="top">
      <div
        className={`rounded-2xl border px-3 py-2.5 select-none transition-colors ${
          latest
            ? 'border-emerald-300/40 bg-emerald-400/10'
            : 'border-white/[0.12] bg-white/[0.05]'
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Phiên bản</div>
            <div className="text-[17px] leading-tight font-bold text-white tracking-tight">{label}</div>
          </div>
          {latest ? (
            <button
              type="button"
              onClick={openUpdate}
              className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 text-xs font-bold shadow-lg shadow-emerald-500/30 cursor-pointer transition-colors"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-900 opacity-50"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-900"></span>
              </span>
              Cập nhật v{latest}
            </button>
          ) : (
            <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 bg-emerald-400/15 border border-emerald-300/30 px-2.5 py-1 rounded-full">
              ✓ Mới nhất
            </span>
          )}
        </div>
        {builtAt && builtAt.isValid() && (
          <div className="text-[10px] text-slate-400 font-mono mt-1.5">Build {builtAt.format('HH:mm DD/MM/YYYY')}</div>
        )}
      </div>
    </Tooltip>
  );
}
