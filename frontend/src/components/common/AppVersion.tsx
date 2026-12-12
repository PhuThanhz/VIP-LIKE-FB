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
        className={`flex items-center justify-between gap-2 h-8 px-3 select-none text-[12px] ${className}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 text-slate-400">
          <span
            className={`h-1.5 w-1.5 rounded-full shrink-0 ${latest ? 'bg-amber-400' : 'bg-emerald-400/80'}`}
          />
          <span className="truncate font-medium text-slate-300">{label}</span>
          {!latest && builtAt && builtAt.isValid() && (
            <span className="truncate text-slate-500">· {builtAt.format('DD/MM')}</span>
          )}
        </span>
        {latest && (
          <button
            type="button"
            onClick={openUpdate}
            className="shrink-0 h-6 px-2.5 rounded-full bg-[#0a84ff] hover:bg-[#409cff] text-white text-[11px] font-semibold cursor-pointer transition-colors"
          >
            Cập nhật v{latest}
          </button>
        )}
      </div>
    </Tooltip>
  );
}
