import React, { useState, lazy, Suspense } from 'react';
import { Tooltip } from 'antd';
import { MenuUnfoldOutlined, MenuFoldOutlined, SafetyCertificateOutlined, DashboardOutlined } from '@ant-design/icons';
const SystemTelemetryModal = lazy(() =>
  import('./common/SystemTelemetryModal').then((m) => ({ default: m.SystemTelemetryModal }))
);
import { useCookieAlert } from './common/CookieAlertManager';
import { getRootNavItem } from '../config/navigation';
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
  const rootItem = getRootNavItem(activeTabKey);

  const [telemetryModalOpen, setTelemetryModalOpen] = useState(false);

  const { openModal } = useCookieAlert();
  return (
    <header className="h-[72px] px-4 sm:px-6 flex items-center select-none">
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
            <h1 className="m-0 truncate text-[26px] font-bold leading-tight tracking-tight text-white">{rootItem.title}</h1>
          </div>
        </div>

        {/* Right: status checks. Dead Vias are counted in the sidebar; wallpaper and settings are in the account menu */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5">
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
