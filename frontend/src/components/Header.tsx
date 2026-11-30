import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Dropdown } from 'antd';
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
} from '@ant-design/icons';
import type { AuthModalTab } from './auth/AuthModal';
const AuthModal = lazy(() => import('./auth/AuthModal'));
const WallpaperModal = lazy(() => import('./common/WallpaperModal'));
const SystemTelemetryModal = lazy(() =>
  import('./common/SystemTelemetryModal').then((m) => ({ default: m.SystemTelemetryModal }))
);
import { useCookieAlert } from './common/CookieAlertManager';
import { getRootNavItem } from '../config/navigation';
import { CurrentUser, isAdmin } from '../auth/session';

interface HeaderProps {
  activeTabKey: string;
  onOpenViaManager: () => void;
  onOpenSettings: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  currentUser: CurrentUser;
  onLogout: () => void;
}

const HeaderComponent: React.FC<HeaderProps> = ({
  activeTabKey,
  onOpenSettings,
  collapsed,
  onToggleCollapse,
  currentUser,
  onLogout,
}) => {
  const currentTab = getRootNavItem(activeTabKey);
  const admin = isAdmin(currentUser);
  const [accountModalTab, setAccountModalTab] = useState<AuthModalTab | null>(null);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [telemetryModalOpen, setTelemetryModalOpen] = useState(false);

  // If user is logged in with default password, prompt them to change it on first entry
  useEffect(() => {
    if (currentUser?.isDefaultPassword) {
      setAccountModalTab('change-password');
    }
  }, [currentUser?.isDefaultPassword]);

  const { totalDeadCount, openModal } = useCookieAlert();
  const displayName = currentUser.fullName || currentUser.username;
  const initial = (displayName || '?').trim().charAt(0).toUpperCase();

  const userMenuItems: MenuProps['items'] = [
    {
      key: 'user-info',
      label: (
        <div className="py-1 min-w-[200px]">
          <div className="text-sm font-semibold text-slate-100 truncate">{displayName}</div>
          <div className="text-xs text-slate-400 truncate">{currentUser.email || `@${currentUser.username}`}</div>
        </div>
      ),
      onClick: () => setAccountModalTab('profile'),
    },
    { type: 'divider' },
    { key: 'profile', icon: <UserOutlined />, label: 'Tài khoản', onClick: () => setAccountModalTab('profile') },
    { key: 'change-password', icon: <LockOutlined className="text-amber-400" />, label: 'Đổi mật khẩu', onClick: () => setAccountModalTab('change-password') },
    { key: 'license', icon: <KeyOutlined />, label: 'Bản quyền', onClick: () => setAccountModalTab('license') },
    ...(admin
      ? [{ key: 'create-user', icon: <UserAddOutlined />, label: 'Tạo tài khoản', onClick: () => setAccountModalTab('create-user') }]
      : []),
    { type: 'divider' },
    { key: 'wallpaper', icon: <PictureOutlined />, label: 'Hình nền', onClick: () => setWallpaperModalOpen(true) },
    { key: 'settings', icon: <SettingOutlined />, label: 'Cài đặt', onClick: onOpenSettings },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', danger: true, onClick: onLogout },
  ];

  return (
    <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 flex items-center border-b border-white/[0.07] bg-[#080d18]/90 backdrop-blur-xl">
      <div className="flex items-center justify-between gap-4 w-full min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            onClick={onToggleCollapse}
            className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          </button>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold tracking-tight text-slate-50 m-0 leading-snug truncate">
              {currentTab.title}
            </h1>
            <p className="text-xs text-slate-400 m-0 leading-snug truncate hidden sm:block">
              {currentTab.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTelemetryModalOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-white/[0.16] text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
            title="Xem chỉ số hiệu năng, độ trễ và Event Loop"
          >
            <DashboardOutlined className="text-sky-400 text-[13px]" />
            <span>Telemetry</span>
          </button>

          <button
            type="button"
            onClick={() => openModal()}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-white/[0.16] text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
            title="Kiểm tra cookie Via còn hiệu lực không"
          >
            <SafetyCertificateOutlined className="text-emerald-400 text-[13px]" />
            <span>Kiểm tra cookie</span>
          </button>

          {totalDeadCount > 0 && (
            <button
              type="button"
              onClick={() => openModal()}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:text-white hover:bg-rose-500/25 transition-all text-xs font-semibold cursor-pointer"
              title="Một số Via bị hết hạn cookie hoặc dính checkpoint! Bấm để cập nhật"
            >
              <WarningFilled className="text-rose-400 text-xs" />
              <span>{totalDeadCount} Via lỗi</span>
            </button>
          )}

          <Dropdown menu={{ items: userMenuItems }} trigger={['click']} placement="bottomRight">
            <button
              type="button"
              className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/[0.16] transition-all cursor-pointer shrink-0"
            >
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-500 text-white text-xs font-bold flex items-center justify-center shadow-sm">
                {initial}
              </span>
              <span className="hidden md:flex flex-col items-start leading-tight text-left">
                <span className="text-xs font-semibold text-slate-100 max-w-[150px] truncate">{displayName}</span>
                <span className="text-[10px] text-slate-400">{admin ? 'Quản trị viên' : 'Thành viên'}</span>
              </span>
              <DownOutlined className="text-[10px] text-slate-400 ml-0.5" />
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
