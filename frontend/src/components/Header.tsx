import React, { useState, lazy, Suspense } from 'react';
import { Tooltip } from 'antd';
import {
  SettingOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  PictureOutlined,
  WarningFilled,
  SafetyCertificateOutlined,
  DashboardOutlined,
  RightOutlined,
} from '@ant-design/icons';
const WallpaperModal = lazy(() => import('./common/WallpaperModal'));
const SystemTelemetryModal = lazy(() =>
  import('./common/SystemTelemetryModal').then((m) => ({ default: m.SystemTelemetryModal }))
);
import { useCookieAlert } from './common/CookieAlertManager';
import { getNavItem, getRootNavItem } from '../config/navigation';
import { CurrentUser } from '../auth/session';

interface HeaderProps {
  activeTabKey: string;
  onOpenViaManager: () => void;
  onOpenSettings: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  currentUser: CurrentUser;
  onLogout: () => void;
  dbConnected?: boolean;
}

const HeaderComponent: React.FC<HeaderProps> = ({
  activeTabKey,
  onOpenSettings,
  collapsed,
  onToggleCollapse,
  currentUser,
  onLogout,
  dbConnected = true,
}) => {
  const activeItem = getNavItem(activeTabKey);
  const rootItem = getRootNavItem(activeTabKey);
  const isChildTab = activeItem.key !== rootItem.key;

  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [telemetryModalOpen, setTelemetryModalOpen] = useState(false);

  const { totalDeadCount, openModal } = useCookieAlert();
  return (
    <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 flex items-center bg-black/10 backdrop-blur-2xl border-b border-white/[0.06] select-none">
      <div className="flex items-center justify-between gap-4 w-full min-w-0">
        {/* Left: Sidebar toggle + Active module badge & title */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Tooltip title={collapsed ? 'Mở rộng thanh menu' : 'Thu gọn thanh menu'} placement="bottomLeft">
            <button
              type="button"
              aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
              onClick={onToggleCollapse}
              className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-slate-300 hover:text-slate-100 hover:bg-white/[0.1] transition-all cursor-pointer"
            >
              {collapsed ? <MenuUnfoldOutlined className="text-sm" /> : <MenuFoldOutlined className="text-sm" />}
            </button>
          </Tooltip>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {isChildTab && (
                <>
                  <span className="text-xs font-medium text-slate-400 hidden md:inline truncate">
                    {rootItem.label}
                  </span>
                  <RightOutlined className="text-[9px] text-slate-600 hidden md:inline shrink-0" />
                </>
              )}
              <h1 className="text-[15px] font-semibold tracking-tight text-slate-50 m-0 leading-tight truncate">
                {activeItem.title}
              </h1>
            </div>
            <p className="text-[11.5px] text-slate-400/90 m-0 mt-0.5 leading-tight truncate hidden sm:block">
              {activeItem.subtitle}
            </p>
          </div>
        </div>

        {/* Right: one compact glass capsule of icon actions (+ a warning pill only when Vias are dead) */}
        <div className="flex items-center gap-2 shrink-0">
          {totalDeadCount > 0 && (
            <Tooltip title="Có Via hết hạn Cookie hoặc bị Checkpoint — bấm để cập nhật ngay">
              <button
                type="button"
                onClick={() => openModal()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 transition-all text-xs font-semibold cursor-pointer"
              >
                <WarningFilled className="text-rose-300 text-xs" />
                <span>{totalDeadCount} Via lỗi</span>
              </button>
            </Tooltip>
          )}

          <div className="flex items-center gap-0.5 p-1 rounded-full bg-white/[0.07] border border-white/[0.1] backdrop-blur-xl">
            {[
              {
                key: 'system',
                title: dbConnected ? 'Hệ thống: bình thường — xem hiệu năng, RAM, Database' : 'Hệ thống: mất kết nối Database',
                onClick: () => setTelemetryModalOpen(true),
                icon: (
                  <span className="relative">
                    <DashboardOutlined className="text-[15px]" />
                    <span
                      className={`absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full ${
                        dbConnected ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                  </span>
                ),
              },
              {
                key: 'cookie',
                title: 'Kiểm tra nhanh Cookie của dàn Via',
                onClick: () => openModal(),
                icon: <SafetyCertificateOutlined className="text-[15px]" />,
              },
              {
                key: 'wallpaper',
                title: 'Đổi ảnh bìa',
                onClick: () => setWallpaperModalOpen(true),
                icon: <PictureOutlined className="text-[15px]" />,
              },
              {
                key: 'settings',
                title: 'Cài đặt hệ thống',
                onClick: onOpenSettings,
                icon: <SettingOutlined className="text-[15px]" />,
              },
            ].map((a) => (
              <Tooltip key={a.key} title={a.title}>
                <button
                  type="button"
                  aria-label={a.title}
                  onClick={a.onClick}
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.12] transition-all cursor-pointer"
                >
                  {a.icon}
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        {wallpaperModalOpen && (
          <WallpaperModal open={wallpaperModalOpen} onClose={() => setWallpaperModalOpen(false)} />
        )}

        {telemetryModalOpen && (
          <SystemTelemetryModal
            open={telemetryModalOpen}
            onClose={() => setTelemetryModalOpen(false)}
          />
        )}
      </Suspense>
    </header>
  );
};

export const Header = React.memo(HeaderComponent);

export default Header;
