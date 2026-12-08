import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Dropdown, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  SettingOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  UserOutlined,
  LogoutOutlined,
  KeyOutlined,
  LockOutlined,
  PictureOutlined,
  UserAddOutlined,
  DownOutlined,
  WarningFilled,
  SafetyCertificateOutlined,
  DashboardOutlined,
  RightOutlined,
} from '@ant-design/icons';
import type { AuthModalTab } from './auth/AuthModal';
const AuthModal = lazy(() => import('./auth/AuthModal'));
const WallpaperModal = lazy(() => import('./common/WallpaperModal'));
const SystemTelemetryModal = lazy(() =>
  import('./common/SystemTelemetryModal').then((m) => ({ default: m.SystemTelemetryModal }))
);
import { useCookieAlert } from './common/CookieAlertManager';
import { getNavItem, getRootNavItem } from '../config/navigation';
import { CurrentUser, isAdmin } from '../auth/session';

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
  const ActiveIcon = activeItem.Icon;

  const admin = isAdmin(currentUser);
  const [accountModalTab, setAccountModalTab] = useState<AuthModalTab | null>(null);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [telemetryModalOpen, setTelemetryModalOpen] = useState(false);

  // Prompt user to change default password on first login
  useEffect(() => {
    if (currentUser?.isDefaultPassword) {
      setAccountModalTab('change-password');
    }
  }, [currentUser?.isDefaultPassword]);

  const { totalDeadCount, openModal } = useCookieAlert();
  const displayName = (currentUser.fullName || currentUser.username || 'User').trim();
  const roleLabel = admin ? 'Quản trị viên' : 'Thành viên';
  // Avoid repeating "Quản trị viên" twice when fullName already contains it
  const subLabel = displayName.toLowerCase().includes('quản trị')
    ? `@${currentUser.username}`
    : roleLabel;
  const initial = (currentUser.username || displayName || 'U').trim().charAt(0).toUpperCase();

  const userMenuItems: MenuProps['items'] = [
    {
      key: 'user-info',
      label: (
        <div className="py-1 min-w-[210px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-100 truncate">{displayName}</span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
              {roleLabel}
            </span>
          </div>
          <div className="text-xs text-slate-400 truncate mt-0.5">
            {currentUser.email || `@${currentUser.username}`}
          </div>
        </div>
      ),
      onClick: () => setAccountModalTab('profile'),
    },
    { type: 'divider' },
    { key: 'profile', icon: <UserOutlined />, label: 'Thông tin tài khoản', onClick: () => setAccountModalTab('profile') },
    { key: 'change-password', icon: <LockOutlined className="text-amber-400" />, label: 'Đổi mật khẩu', onClick: () => setAccountModalTab('change-password') },
    { key: 'license', icon: <KeyOutlined />, label: 'Bản quyền phần mềm', onClick: () => setAccountModalTab('license') },
    ...(admin
      ? [{ key: 'create-user', icon: <UserAddOutlined />, label: 'Tạo tài khoản mới', onClick: () => setAccountModalTab('create-user') }]
      : []),
    { type: 'divider' },
    { key: 'wallpaper', icon: <PictureOutlined />, label: 'Đổi hình nền', onClick: () => setWallpaperModalOpen(true) },
    { key: 'settings', icon: <SettingOutlined />, label: 'Cài đặt hệ thống', onClick: onOpenSettings },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', danger: true, onClick: onLogout },
  ];

  return (
    <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 flex items-center border-b border-white/[0.07] bg-[#080d18]/90 backdrop-blur-xl select-none">
      <div className="flex items-center justify-between gap-4 w-full min-w-0">
        {/* Left: Sidebar toggle + Active module badge & title */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Tooltip title={collapsed ? 'Mở rộng thanh menu' : 'Thu gọn thanh menu'} placement="bottomLeft">
            <button
              type="button"
              aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
              onClick={onToggleCollapse}
              className="w-9 h-9 rounded-xl shrink-0 flex items-center justify-center text-slate-400 hover:text-slate-100 bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] hover:border-white/[0.15] transition-all cursor-pointer"
            >
              {collapsed ? <MenuUnfoldOutlined className="text-sm" /> : <MenuFoldOutlined className="text-sm" />}
            </button>
          </Tooltip>

          <div className="hidden sm:flex w-9 h-9 rounded-xl shrink-0 items-center justify-center bg-gradient-to-br from-white/[0.06] to-white/[0.02] border border-white/[0.08] shadow-inner">
            <ActiveIcon className={`text-base ${activeItem.iconColor}`} />
          </div>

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

        {/* Right: Unified h-9 quick-action pills + User profile */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Cookie status / check button (merges normal check & dead-via alert into one clean pill) */}
          {totalDeadCount > 0 ? (
            <Tooltip title="Có Via hết hạn Cookie hoặc bị Checkpoint — bấm để cập nhật ngay">
              <button
                type="button"
                onClick={() => openModal()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 hover:text-white transition-all text-xs font-semibold cursor-pointer shadow-sm shadow-rose-950/40"
              >
                <WarningFilled className="text-rose-400 text-xs animate-pulse" />
                <span>{totalDeadCount} Via lỗi</span>
              </button>
            </Tooltip>
          ) : (
            <Tooltip title="Kiểm tra nhanh hiệu lực Cookie của dàn Via">
              <button
                type="button"
                onClick={() => openModal()}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/[0.035] hover:bg-white/[0.08] border border-white/[0.08] hover:border-emerald-500/35 text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
              >
                <SafetyCertificateOutlined className="text-emerald-400 text-[13px]" />
                <span>Kiểm tra Cookie</span>
              </button>
            </Tooltip>
          )}

          {/* System Telemetry / Health pill */}
          <Tooltip title="Xem chỉ số hiệu năng, RAM, Database & độ trễ hệ thống">
            <button
              type="button"
              onClick={() => setTelemetryModalOpen(true)}
              className="hidden md:inline-flex items-center gap-2 h-9 px-3 rounded-xl bg-white/[0.035] hover:bg-white/[0.08] border border-white/[0.08] hover:border-sky-500/35 text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
            >
              <span className="relative flex h-2 w-2">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${
                    dbConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    dbConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </span>
              <DashboardOutlined className="text-sky-400 text-[13px]" />
              <span>Hệ thống</span>
            </button>
          </Tooltip>

          {/* Quick Settings icon button */}
          <Tooltip title="Cài đặt hệ thống">
            <button
              type="button"
              aria-label="Cài đặt hệ thống"
              onClick={onOpenSettings}
              className="hidden sm:inline-flex w-9 h-9 rounded-xl items-center justify-center bg-white/[0.035] hover:bg-white/[0.08] border border-white/[0.08] hover:border-white/[0.18] text-slate-300 hover:text-white transition-all cursor-pointer"
            >
              <SettingOutlined className="text-[14px]" />
            </button>
          </Tooltip>

          <div className="hidden sm:block h-5 w-px bg-white/[0.08] mx-0.5" />

          {/* User Profile Dropdown */}
          <Dropdown menu={{ items: userMenuItems }} trigger={['click']} placement="bottomRight">
            <button
              type="button"
              className="flex items-center gap-2.5 h-9 pl-1.5 pr-3 rounded-xl border border-white/[0.09] bg-white/[0.04] hover:bg-white/[0.08] hover:border-cyan-500/35 transition-all cursor-pointer shrink-0"
            >
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 text-white text-xs font-bold flex items-center justify-center shadow-sm shadow-cyan-950/50">
                {initial}
              </span>
              <span className="hidden md:flex flex-col items-start leading-none text-left">
                <span className="text-xs font-semibold text-slate-100 max-w-[155px] truncate">
                  {displayName}
                </span>
                <span className="text-[10px] text-slate-400 mt-0.5 font-mono">{subLabel}</span>
              </span>
              <DownOutlined className="text-[9px] text-slate-400 ml-0.5" />
            </button>
          </Dropdown>
        </div>
      </div>

      <Suspense fallback={null}>
        {wallpaperModalOpen && (
          <WallpaperModal open={wallpaperModalOpen} onClose={() => setWallpaperModalOpen(false)} />
        )}

        {accountModalTab && (
          <AuthModal
            open
            initialTab={accountModalTab}
            onClose={() => setAccountModalTab(null)}
            currentUser={currentUser}
            onLogout={onLogout}
          />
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
