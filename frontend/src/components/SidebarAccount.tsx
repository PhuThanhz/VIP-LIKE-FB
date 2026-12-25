import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import {
  SettingOutlined,
  UserOutlined,
  LogoutOutlined,
  KeyOutlined,
  LockOutlined,
  PictureOutlined,
  UserAddOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import type { AuthModalTab } from './auth/AuthModal';
import { CurrentUser, PASSWORD_PROMPTED_KEY, isAdmin } from '../auth/session';

const AuthModal = lazy(() => import('./auth/AuthModal'));
const WallpaperModal = lazy(() => import('./common/WallpaperModal'));

interface SidebarAccountProps {
  currentUser: CurrentUser;
  collapsed: boolean;
  onLogout: () => void;
  onOpenSettings: () => void;
}

/** Account card pinned to the bottom of the sidebar (profile, password, wallpaper, settings, logout) */
const SidebarAccountComponent: React.FC<SidebarAccountProps> = ({
  currentUser,
  collapsed,
  onLogout,
  onOpenSettings,
}) => {
  const admin = isAdmin(currentUser);
  const [accountModalTab, setAccountModalTab] = useState<AuthModalTab | null>(null);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);

  // Ask once per sign-in, not on every page load; afterwards the account card keeps a quiet reminder
  useEffect(() => {
    if (!currentUser.isDefaultPassword || localStorage.getItem(PASSWORD_PROMPTED_KEY) === currentUser.username) return;
    localStorage.setItem(PASSWORD_PROMPTED_KEY, currentUser.username);
    setAccountModalTab('change-password');
  }, [currentUser.isDefaultPassword, currentUser.username]);

  const displayName = (currentUser.fullName || currentUser.username || 'User').trim();
  const roleLabel = admin ? 'Quản trị viên' : 'Thành viên';
  const subLabel = displayName.toLowerCase().includes('quản trị') ? `@${currentUser.username}` : roleLabel;
  const initial = (currentUser.username || displayName || 'U').trim().charAt(0).toUpperCase();

  const items: MenuProps['items'] = [
    {
      key: 'user-info',
      label: (
        <div className="py-1 min-w-[210px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-100 truncate">{displayName}</span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 shrink-0">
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
    <>
      <Dropdown menu={{ items }} trigger={['click']} placement="topLeft">
        <button
          type="button"
          title={displayName}
          className={`w-full flex items-center rounded-2xl border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.11] transition-all cursor-pointer ${
            collapsed ? 'justify-center p-1.5' : 'gap-2.5 p-2 text-left'
          }`}
        >
          <span className="w-9 h-9 rounded-full bg-gradient-to-br from-sky-400 to-blue-600 text-white text-sm font-bold flex items-center justify-center shrink-0 shadow-md shadow-blue-950/50">
            {initial}
          </span>
          {!collapsed && (
            <>
              <span className="flex flex-col min-w-0 flex-1 leading-tight">
                <span className="text-[13px] font-semibold text-white truncate">{displayName}</span>
                <span className={`text-[11px] truncate mt-0.5 ${currentUser.isDefaultPassword ? 'text-amber-300' : 'text-slate-400'}`}>
                  {currentUser.isDefaultPassword ? 'Nên đổi mật khẩu' : subLabel}
                </span>
              </span>
              <MoreOutlined className="text-slate-400 text-sm shrink-0" />
            </>
          )}
        </button>
      </Dropdown>

      <Suspense fallback={null}>
        {wallpaperModalOpen && <WallpaperModal open={wallpaperModalOpen} onClose={() => setWallpaperModalOpen(false)} />}
        {accountModalTab && (
          <AuthModal
            open
            initialTab={accountModalTab}
            onClose={() => setAccountModalTab(null)}
            currentUser={currentUser}
            onLogout={onLogout}
          />
        )}
      </Suspense>
    </>
  );
};

export const SidebarAccount = React.memo(SidebarAccountComponent);
export default SidebarAccount;
