import { offerTopUpAfterCookieUpdate } from '../../utils/topUp';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Modal, Tabs, Alert, Input, Button, Tag, Space, Segmented, Typography, Table, Badge, App } from 'antd';
import {
  WarningFilled,
  AlertOutlined,
  CheckCircleOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  SafetyCertificateOutlined,
  CloseOutlined,
  KeyOutlined,
  ExclamationCircleOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import api from '../../config/axios';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import { parseFacebookCookie } from '../../utils/cookieHelper';

const { Text, Paragraph } = Typography;
const { TextArea } = Input;

export interface DeadViaItem {
  id: number | string;
  uid: string;
  viaName?: string;
  tokenStatus: string;
  proxyUrl?: string;
  lastCheckedAt?: string;
}

export interface CookieAlertItem {
  id: string;
  uid: string;
  viaName: string;
  status: string;
  reason: string;
  detectedAt: string;
  isRead: boolean;
}

export interface CookieAlertContextType {
  alerts: CookieAlertItem[];
  deadVias: DeadViaItem[];
  totalDeadCount: number;
  unreadCount: number;
  isModalOpen: boolean;
  selectedUidForUpdate: string;
  openModal: (uid?: string) => void;
  closeModal: () => void;
  dismissAlert: (id?: string, all?: boolean) => Promise<void>;
  quickUpdateCookie: (uid: string, cookieString: string, proxyUrl?: string) => Promise<boolean>;
  refreshAlerts: () => Promise<void>;
  isCheckingHealth: boolean;
  runHealthCheck: (cookieString?: string, viaId?: string | number, proxyUrl?: string) => Promise<any>;
}

const CookieAlertContext = createContext<CookieAlertContextType | null>(null);

export const useCookieAlert = () => {
  const ctx = useContext(CookieAlertContext);
  if (!ctx) {
    throw new Error('useCookieAlert must be used within a CookieAlertProvider');
  }
  return ctx;
};

/** Plays an alert sound with the Web Audio API (no external audio file needed) */
export const playAlertSound = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, ctx.currentTime); // A4
    osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.12); // E5
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.24); // A5

    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch {}
};

/** Helper to emit a cookie-expired event from anywhere in the app */
export const triggerCookieExpiredAlert = (detail: {
  uid: string;
  viaName?: string;
  reason?: string;
  isCheckpoint?: boolean;
}) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cookie_expired', { detail }));
  }
};

const POLL_INTERVAL_MS = 15000;

export const CookieAlertProvider: React.FC<{
  children: React.ReactNode;
  onNavigateToViaManager?: () => void;
}> = ({ children, onNavigateToViaManager }) => {
  const { notification, message } = App.useApp();
  const [alerts, setAlerts] = useState<CookieAlertItem[]>([]);
  const [deadVias, setDeadVias] = useState<DeadViaItem[]>([]);
  const [totalDeadCount, setTotalDeadCount] = useState<number>(0);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [selectedUidForUpdate, setSelectedUidForUpdate] = useState<string>('');
  const knownDeadUidsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef<boolean>(true);

  const fetchAlerts = useCallback(async (silent = true) => {
    try {
      const res = await api.get('/buff-vias/alerts');
      if (res.data?.success) {
        const incomingDeadVias: DeadViaItem[] = res.data.deadVias || [];
        const incomingAlerts: CookieAlertItem[] = res.data.recentAlerts || [];
        const deadCount = res.data.totalDeadCount || incomingDeadVias.length;
        const unread = res.data.unreadAlertsCount || 0;

        setDeadVias(incomingDeadVias);
        setAlerts(incomingAlerts);
        setTotalDeadCount(deadCount);
        setUnreadCount(unread);

        const currentUids = new Set(incomingDeadVias.map((v) => v.uid));

        // If a newly dead Via is detected that we didn't know about before
        if (!isFirstLoadRef.current) {
          const newDead = incomingDeadVias.filter((v) => !knownDeadUidsRef.current.has(v.uid));
          if (newDead.length > 0) {
            playAlertSound();
            setIsModalOpen(true);
            setSelectedUidForUpdate(newDead[0].uid);

            notification.error({
              key: `dead-cookie-alert-${Date.now()}`,
              message: '🚨 CẢNH BÁO: VIA HẾT HẠN COOKIE!',
              description: (
                <div className="space-y-1">
                  <div>
                    Phát hiện <span className="font-bold text-rose-400">{newDead.length} Via</span> bị lỗi Cookie hoặc Checkpoint.
                  </div>
                  <div className="text-xs text-slate-400">
                    {newDead.map((v) => `${v.viaName || v.uid} (${v.tokenStatus})`).join(', ')}
                  </div>
                  <div className="pt-1">
                    <Button
                      size="small"
                      type="primary"
                      danger
                      icon={<ThunderboltOutlined />}
                      onClick={() => {
                        setSelectedUidForUpdate(newDead[0].uid);
                        setIsModalOpen(true);
                      }}
                    >
                      Cập nhật Cookie ngay
                    </Button>
                  </div>
                </div>
              ),
              placement: 'topRight',
              duration: 10,
            });
          }
        } else {
          // First load: if some Vias are already dead, warn once so the user knows
          if (deadCount > 0) {
            notification.warning({
              key: 'init-dead-cookie-warning',
              message: '⚠️ Một số Via cần cập nhật Cookie',
              description: `${deadCount} Via đã hết hạn hoặc dính checkpoint. Cập nhật để không gián đoạn tương tác.`,
              placement: 'bottomRight',
              duration: 8,
              btn: (
                <Button
                  size="small"
                  type="primary"
                  onClick={() => setIsModalOpen(true)}
                  icon={<ThunderboltOutlined />}
                >
                  Xem & Cập nhật
                </Button>
              ),
            });
          }
          isFirstLoadRef.current = false;
        }

        knownDeadUidsRef.current = currentUids;
      }
    } catch (err: any) {
      if (!silent) {
        console.warn('[CookieAlert] Failed to check cookie alerts:', err?.message);
      }
    }
  }, [notification]);

  useEffect(() => {
    fetchAlerts(false);
  }, [fetchAlerts]);
  useVisibleInterval(() => fetchAlerts(true), POLL_INTERVAL_MS);

  // Listen for instant events from the Buff Stream or Queue Worker
  useEffect(() => {
    const handleImmediateDead = (evt: Event) => {
      const custom = evt as CustomEvent<{
        uid?: string;
        viaName?: string;
        reason?: string;
        isCheckpoint?: boolean;
      }>;
      const detail = (custom.detail || {}) as {
        uid?: string;
        viaName?: string;
        reason?: string;
        isCheckpoint?: boolean;
      };
      playAlertSound();
      if (detail.uid) {
        setSelectedUidForUpdate(detail.uid);
      }
      setIsModalOpen(true);

      notification.error({
        key: `immediate-cookie-dead-${detail.uid || Date.now()}`,
        message: '🚨 MỘT VIA VỪA HẾT HẠN COOKIE KHI ĐANG TƯƠNG TÁC!',
        description: (
          <div className="space-y-1">
            <div className="font-semibold text-rose-400">
              {detail.viaName || `Via ${detail.uid}`} · {detail.isCheckpoint ? 'Checkpoint' : 'Cookie hết hạn'}
            </div>
            <div className="text-xs text-slate-300">
              {detail.reason || 'Facebook chuyển về trang đăng nhập hoặc yêu cầu kiểm tra bảo mật.'}
            </div>
          </div>
        ),
        placement: 'topRight',
        duration: 0,
      });

      fetchAlerts(true);
    };

    window.addEventListener('cookie_expired', handleImmediateDead);
    return () => window.removeEventListener('cookie_expired', handleImmediateDead);
  }, [fetchAlerts, notification]);

  const openModal = useCallback((uid?: string) => {
    if (uid) setSelectedUidForUpdate(uid);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const dismissAlert = useCallback(async (id?: string, all = false) => {
    try {
      await api.post('/buff-vias/alerts/dismiss', { id, all });
      setAlerts((prev) => (all ? [] : prev.filter((a) => a.id !== id)));
      setUnreadCount(0);
    } catch {}
  }, []);

  const quickUpdateCookie = useCallback(
    async (uid: string, cookieString: string, proxyUrl?: string) => {
      try {
        const res = await api.post('/buff-vias/quick-update-cookie', {
          uid,
          cookieString,
          proxyUrl,
        });
        if (res.data?.success) {
          window.dispatchEvent(new Event('viplike:via-updated'));
          message.success(res.data.message || 'Đã lưu Cookie mới!');
          await fetchAlerts(true);
          offerTopUpAfterCookieUpdate();
          return true;
        } else {
          message.error(res.data?.error || 'Không cập nhật được cookie');
          return false;
        }
      } catch (err: any) {
        message.error(err.response?.data?.error || err.message || 'Lỗi cập nhật Cookie');
        return false;
      }
    },
    [fetchAlerts, message]
  );

  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);

  const runHealthCheck = useCallback(
    async (cookieString?: string, viaId?: string | number, proxyUrl?: string) => {
      setIsCheckingHealth(true);
      message.loading({
        content: cookieString
          ? 'Đang kiểm tra Cookie trên Facebook...'
          : 'Đang kiểm tra mọi Via trên Facebook...',
        key: 'checkHealth',
      });
      try {
        const res = await api.post('/buff-vias/health-check', { cookieString, viaId, proxyUrl });
        if (res.data?.success) {
          if (cookieString) {
            const first = res.data.vias?.[0];
            if (first?.isLive) {
              message.success({
                content: `✅ Cookie CÒN SỐNG (LIVE)! Tài khoản: ${first.name || first.uid}`,
                key: 'checkHealth',
                duration: 4,
              });
            } else if (first?.status !== 'EXPIRED' && first?.status !== 'CHECKPOINT') {
              message.warning({
                content: `Chưa kiểm tra được Cookie (lỗi mạng hoặc proxy)${first?.error ? `: ${first.error}` : ''}`,
                key: 'checkHealth',
                duration: 5,
              });
            } else {
              message.error({
                content: `Cookie ${first.status === 'CHECKPOINT' ? 'bị checkpoint' : 'hết hạn'}`,
                key: 'checkHealth',
                duration: 5,
              });
            }
          } else {
            message.success({
              content: `Kiểm tra xong: ${res.data.liveCount}/${res.data.total} Via LIVE và ổn định!`,
              key: 'checkHealth',
              duration: 4,
            });
          }
          await fetchAlerts(true);
          return res.data;
        } else {
          message.error({ content: res.data?.error || 'Lỗi kiểm tra Cookie', key: 'checkHealth' });
          return null;
        }
      } catch (err: any) {
        message.error({
          content: err.response?.data?.error || err.message || 'Lỗi kiểm tra cookie',
          key: 'checkHealth',
        });
        return null;
      } finally {
        setIsCheckingHealth(false);
      }
    },
    [fetchAlerts, message]
  );

  return (
    <CookieAlertContext.Provider
      value={{
        alerts,
        deadVias,
        totalDeadCount,
        unreadCount,
        isModalOpen,
        selectedUidForUpdate,
        openModal,
        closeModal,
        dismissAlert,
        quickUpdateCookie,
        refreshAlerts: fetchAlerts,
        isCheckingHealth,
        runHealthCheck,
      }}
    >
      {children}
      <CookieAlertModal
        open={isModalOpen}
        onClose={closeModal}
        onNavigateToViaManager={onNavigateToViaManager}
      />
    </CookieAlertContext.Provider>
  );
};

/** Warning banner pinned at the top of the page */
export const CookieAlertBanner: React.FC = () => {
  const { totalDeadCount, deadVias, openModal } = useCookieAlert();
  const [dismissed, setDismissed] = useState(false);

  // Show the banner again if the number of dead vias goes up
  const prevCountRef = useRef(totalDeadCount);
  useEffect(() => {
    if (totalDeadCount > prevCountRef.current) {
      setDismissed(false);
    }
    prevCountRef.current = totalDeadCount;
  }, [totalDeadCount]);

  if (totalDeadCount === 0 || dismissed) return null;

  const firstFew = deadVias.slice(0, 3).map((v) => v.viaName || v.uid).join(', ');
  const more = deadVias.length > 3 ? ` và ${deadVias.length - 3} Via khác` : '';

  return (
    <div className="relative z-30 bg-gradient-to-r from-rose-950/90 via-red-900/80 to-amber-950/90 border-b border-rose-600/40 px-4 py-2.5 shadow-lg backdrop-blur-md animate-in fade-in duration-300">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex items-center gap-2.5 min-w-0 text-rose-200">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
          </span>
          <WarningFilled className="text-amber-400 text-base shrink-0" />
          <div className="truncate">
            <span className="font-bold text-white uppercase tracking-wide mr-1.5">
              Cảnh báo hết hạn cookie:
            </span>
            <span className="text-rose-100">
              <strong className="text-amber-300 font-bold">{totalDeadCount} Via</strong> đang bị gián đoạn ({firstFew}{more}). Vui lòng cập nhật Cookie để tiếp tục tương tác!
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="small"
            type="primary"
            danger
            icon={<ThunderboltOutlined />}
            onClick={() => openModal()}
            className="!font-semibold shadow-md !bg-rose-600 hover:!bg-rose-500 !border-rose-400"
          >
            Cập nhật Cookie ngay
          </Button>
          <Button
            size="small"
            type="text"
            icon={<CloseOutlined />}
            onClick={() => setDismissed(true)}
            className="!text-rose-300 hover:!text-white hover:!bg-rose-900/50"
            title="Tạm ẩn cảnh báo"
          />
        </div>
      </div>
    </div>
  );
};

/** Warning & quick Cookie update popup modal */
export const CookieAlertModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigateToViaManager?: () => void;
}> = ({ open, onClose, onNavigateToViaManager }) => {
  const {
    deadVias,
    alerts,
    totalDeadCount,
    selectedUidForUpdate,
    quickUpdateCookie,
    refreshAlerts,
    dismissAlert,
    isCheckingHealth,
    runHealthCheck,
  } = useCookieAlert();

  const { message } = App.useApp();
  const [activeTab, setActiveTab] = useState<'list' | 'update' | 'check'>('list');
  const [cookieInputMode, setCookieInputMode] = useState<'xs_only' | 'full'>('full');
  const [targetUid, setTargetUid] = useState<string>('');
  const [xsOnlyInput, setXsOnlyInput] = useState<string>('');
  const [newCookie, setNewCookie] = useState<string>('');
  const [newProxy, setNewProxy] = useState<string>('');
  const [updating, setUpdating] = useState<boolean>(false);
  const [testingUid, setTestingUid] = useState<string>('');

  // Tab 3: check any Cookie
  const [testCookieInput, setTestCookieInput] = useState<string>('');
  const [testProxyInput, setTestProxyInput] = useState<string>('');
  const [testingStandalone, setTestingStandalone] = useState<boolean>(false);
  const [standaloneResult, setStandaloneResult] = useState<any>(null);

  const cookieTextAreaRef = useRef<any>(null);
  const wasOpenRef = useRef<boolean>(false);
  const deadViasRef = useRef<DeadViaItem[]>(deadVias);
  deadViasRef.current = deadVias;

  // Only initialize the form when the modal just opened (false → true), not on every 15s poll
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setCookieInputMode('full');
    if (selectedUidForUpdate) {
      setTargetUid(selectedUidForUpdate);
      setActiveTab('update');
    } else if (deadViasRef.current.length > 0) {
      setTargetUid(deadViasRef.current[0].uid);
      setActiveTab('list');
    }
  }, [open, selectedUidForUpdate]);

  // While open, if another Via just died (selectedUid changed) → switch to that Via
  const prevSelectedRef = useRef<string>(selectedUidForUpdate);
  useEffect(() => {
    if (open && selectedUidForUpdate && selectedUidForUpdate !== prevSelectedRef.current) {
      setTargetUid(selectedUidForUpdate);
      setActiveTab('update');
    }
    prevSelectedRef.current = selectedUidForUpdate;
  }, [open, selectedUidForUpdate]);

  // Auto-focus the cookie paste box when entering the update tab
  useEffect(() => {
    if (open && activeTab === 'update' && cookieInputMode === 'full') {
      const t = setTimeout(() => cookieTextAreaRef.current?.focus?.(), 150);
      return () => clearTimeout(t);
    }
  }, [open, activeTab, cookieInputMode]);

  const parsedFull = useMemo(() => parseFacebookCookie(newCookie), [newCookie]);
  const fullReady = Boolean(parsedFull.c_user && parsedFull.xs);
  const uidMismatch = Boolean(parsedFull.c_user && targetUid && parsedFull.c_user !== targetUid.trim());

  const handleStartUpdate = (uid: string) => {
    setTargetUid(uid);
    setActiveTab('update');
  };

  const handleDoUpdate = async () => {
    if (!targetUid.trim()) {
      return;
    }
    const rawVal = cookieInputMode === 'xs_only' ? xsOnlyInput.trim() : newCookie.trim();
    if (!rawVal) {
      return;
    }
    const parsed = parseFacebookCookie(rawVal);
    let payloadCookie = '';
    if (parsed.isJson || parsed.valid) {
      payloadCookie = parsed.cookieString;
    } else if (cookieInputMode === 'xs_only') {
      const cleanXs = rawVal.replace(/^xs=/i, '').replace(/;$/, '').trim();
      payloadCookie = `c_user=${targetUid.trim()}; xs=${cleanXs};`;
    } else {
      payloadCookie = rawVal;
    }

    setUpdating(true);
    try {
      const success = await quickUpdateCookie(targetUid.trim(), payloadCookie, newProxy.trim());
      if (success) {
        setXsOnlyInput('');
        setNewCookie('');
        setNewProxy('');
        if (deadVias.length <= 1) {
          onClose();
        } else {
          setActiveTab('list');
        }
      }
    } finally {
      setUpdating(false);
    }
  };

  const selectedViaInfo = deadVias.find((v) => v.uid === targetUid);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={600}
      centered
      className="cookie-alert-modal apple-sheet"
      title={
        <div className="flex items-center gap-2.5">
          <span className="h-7 w-7 rounded-full bg-rose-500/15 text-rose-400 inline-flex items-center justify-center text-[13px]">
            <WarningFilled />
          </span>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold text-white">Via cần cập nhật Cookie</div>
            <div className="text-[12px] font-normal text-slate-400">Cookie hết hạn hoặc bị checkpoint</div>
          </div>
        </div>
      }
    >
      <div className="pt-2">
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as any)}
          items={[
            {
              key: 'list',
              label: (
                <span className="flex items-center gap-1.5">
                  Via lỗi
                  {totalDeadCount > 0 && (
                    <span className="text-[11px] text-slate-400 tabular-nums">{totalDeadCount}</span>
                  )}
                </span>
              ),
              children: (
                <div className="space-y-4 pt-1">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[13px] text-slate-400 leading-relaxed m-0">
                      Via lỗi sẽ tạm dừng tương tác để tránh bị khóa. Dán Cookie mới để chạy lại.
                    </p>
                    <Button
                      size="small"
                      loading={isCheckingHealth}
                      onClick={() => runHealthCheck()}
                      className="shrink-0"
                    >
                      Kiểm tra tất cả
                    </Button>
                  </div>

                  {deadVias.length === 0 ? (
                    <div className="py-10 text-center">
                      <CheckCircleOutlined className="text-3xl text-emerald-400 mb-2" />
                      <div className="text-[15px] font-semibold text-slate-200">
                        Không có Via nào lỗi Cookie
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Mọi tài khoản Via trong hệ thống đều ổn định.
                      </p>
                    </div>
                  ) : (
                    <div className="apple-list max-h-[380px] overflow-y-auto">
                      {deadVias.map((via) => {
                        const matchingAlert = alerts.find((a) => a.uid === via.uid);
                        const isCheckpoint =
                          via.tokenStatus === 'CHECKPOINT' || matchingAlert?.status === 'CHECKPOINT';

                        return (
                          <div
                            key={via.uid}
                            className="apple-list-row flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${isCheckpoint ? 'bg-amber-400' : 'bg-rose-400'}`} />
                                <span className="font-medium text-slate-100 text-[14px] truncate">
                                  {via.viaName || `Via ${via.uid}`}
                                </span>
                                <span className="text-[12px] text-slate-500 shrink-0">
                                  {isCheckpoint ? 'Checkpoint' : 'Hết hạn'}
                                </span>
                              </div>
                              <div className="text-[12px] text-slate-400 leading-relaxed mt-0.5 pl-3.5 truncate">
                                <span className="font-mono text-slate-500">{via.uid}</span>{' · '}
                                {matchingAlert?.reason ||
                                  (isCheckpoint
                                    ? 'Facebook yêu cầu xác minh, cần lấy Cookie mới'
                                    : 'Phiên đăng nhập đã hết')}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <Button
                                size="small"
                                type="text"
                                loading={testingUid === via.uid}
                                onClick={async () => {
                                  setTestingUid(via.uid);
                                  try {
                                    await runHealthCheck(undefined, via.id, via.proxyUrl);
                                  } finally {
                                    setTestingUid('');
                                  }
                                }}
                                className="!text-slate-300"
                              >
                                Kiểm tra
                              </Button>
                              <Button
                                type="primary"
                                size="small"
                                onClick={() => handleStartUpdate(via.uid)}
                              >
                                Cập nhật
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <Button
                      size="small"
                      type="text"
                      icon={<ReloadOutlined />}
                      onClick={() => refreshAlerts()}
                      className="!text-slate-400"
                    >
                      Làm mới danh sách
                    </Button>

                    <Space>
                      {onNavigateToViaManager && (
                        <Button
                          size="small"
                          type="text"
                          onClick={() => {
                            onClose();
                            onNavigateToViaManager();
                          }}
                        >
                          Quản lý Via
                        </Button>
                      )}
                      <Button
                        size="small"
                        onClick={() => {
                          dismissAlert(undefined, true);
                          onClose();
                        }}
                      >
                        Đóng
                      </Button>
                    </Space>
                  </div>
                </div>
              ),
            },
            {
              key: 'update',
              label: (
<span>Cập nhật Cookie</span>
              ),
              children: (
                <div className="space-y-4 pt-1">
                  {(() => {
                    const chips = [...deadVias];
                    if (targetUid && !chips.some((v) => v.uid === targetUid)) {
                      chips.unshift({ id: targetUid, uid: targetUid, tokenStatus: 'EXPIRED' });
                    }
                    if (chips.length <= 1) return null;
                    return (
                      <div className="space-y-2">
                        <div className="text-[12px] text-slate-400">Via cần cập nhật</div>
                        <div className="flex gap-2 flex-wrap">
                          {chips.map((v) => (
                            <button
                              key={v.uid}
                              type="button"
                              onClick={() => setTargetUid(v.uid)}
                              className={`px-3 h-7 rounded-full text-[12px] transition-colors ${
                                targetUid === v.uid
                                  ? 'bg-[#0a84ff] text-white'
                                  : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
                              }`}
                            >
                              {v.viaName || v.uid} {v.viaName ? `(${v.uid})` : ''}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-[12px] text-slate-400 mb-1.5">
                      UID tài khoản{selectedViaInfo?.viaName ? ` · ${selectedViaInfo.viaName}` : ''}
                    </label>
                    <Input
                      value={targetUid}
                      onChange={(e) => setTargetUid(e.target.value.trim())}
                      placeholder="Nhập UID tài khoản (VD: 100089123456789)"
                      className="font-mono text-sm"
                    />
                  </div>

                  {/* COOKIE INPUT METHOD */}
                  <Segmented
                    block
                    value={cookieInputMode}
                    onChange={(v) => setCookieInputMode(v as typeof cookieInputMode)}
                    options={[
                      { label: 'Dán Cookie / JSON', value: 'full' },
                      { label: 'Chỉ xs', value: 'xs_only' },
                    ]}
                  />

                  {cookieInputMode === 'full' ? (
                    <div>
                      <label className="block text-[12px] text-slate-400 mb-1.5">
                        Cookie mới — xuất từ J2TEAM Cookies hoặc Cookie-Editor trên facebook.com rồi dán vào đây
                      </label>
                      <TextArea
                        ref={cookieTextAreaRef}
                        rows={6}
                        value={newCookie}
                        onChange={(e) => setNewCookie(e.target.value)}
                        placeholder="Dán JSON hoặc chuỗi c_user=…; xs=…"
                        className="font-mono text-xs"
                      />

                      {newCookie.trim() && (
                        <div
                          className={`mt-2 p-3 rounded-xl border text-xs space-y-1.5 ${
                            fullReady && !uidMismatch
                              ? 'bg-emerald-950/30 border-emerald-700/50'
                              : 'bg-amber-950/30 border-amber-700/50'
                          }`}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            {fullReady && !uidMismatch ? (
                              <Tag color="success" className="!m-0 font-semibold">✅ Cookie hợp lệ, sẵn sàng lưu</Tag>
                            ) : (
                              <Tag color="warning" className="!m-0 font-semibold">
                                ⚠️{' '}
                                {!parsedFull.c_user && !parsedFull.xs
                                  ? 'Chưa đọc được cookie'
                                  : !parsedFull.xs
                                  ? 'Thiếu xs'
                                  : !parsedFull.c_user
                                  ? 'Thiếu c_user'
                                  : 'UID không khớp'}
                              </Tag>
                            )}
                            <span className="text-slate-400">
                              {parsedFull.isJson ? 'JSON' : 'Chuỗi cookie'} · {parsedFull.cookieCount} cookies
                            </span>
                          </div>
                          <div className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 font-mono text-[11px]">
                            <span className="text-slate-500">c_user</span>
                            <span className={parsedFull.c_user ? 'text-slate-200' : 'text-rose-400'}>
                              {parsedFull.c_user || 'none'}
                            </span>
                            <span className="text-slate-500">xs</span>
                            <span className={`truncate ${parsedFull.xs ? 'text-slate-200' : 'text-rose-400'}`}>
                              {parsedFull.xs ? `${parsedFull.xs.slice(0, 18)}…` : 'none'}
                            </span>
                          </div>
                          {uidMismatch && (
                            <div className="flex items-center justify-between gap-2 flex-wrap text-amber-200">
                              <span>
                                Cookie này thuộc UID <b className="font-mono">{parsedFull.c_user}</b>, không phải <b className="font-mono">{targetUid}</b>.
                              </span>
                              <Button size="small" onClick={() => setTargetUid(parsedFull.c_user)}>
                                Dùng UID {parsedFull.c_user}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[12px] text-slate-400 mb-1.5">
                        Giá trị xs — chỉ lưu c_user + xs nên dễ bị checkpoint hơn
                      </label>
                      <TextArea
                        rows={3}
                        value={xsOnlyInput}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          const parsed = parseFacebookCookie(val);
                          if (parsed.isJson) {
                            // JSON pasted into the xs box → switch to full mode to keep every cookie
                            setNewCookie(val);
                            setXsOnlyInput('');
                            setCookieInputMode('full');
                            message.info('Phát hiện JSON Cookie, đã chuyển sang chế độ dán đầy đủ');
                            return;
                          }
                          const xsMatch = val.match(/(?:^|;\s*)xs=([^;]+)/)?.[1];
                          setXsOnlyInput(xsMatch || val.replace(/^xs=/i, '').replace(/;$/, '').trim());
                        }}
                        placeholder="VD: 2%3A0UeZEJylLU5ccA%3A2%3A1793101411…"
                        className="font-mono text-xs"
                      />
                      <div className="mt-1.5 text-[11px] text-slate-400">
                        Sẽ được lưu thành <code>c_user={targetUid || 'UID'}; xs=…</code>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] text-slate-400 mb-1.5">
                      Proxy <span className="text-slate-500">· không bắt buộc, để trống để giữ proxy cũ</span>
                    </label>
                    <Input
                      value={newProxy}
                      onChange={(e) => setNewProxy(e.target.value.trim())}
                      placeholder={
                        selectedViaInfo?.proxyUrl
                          ? `Proxy hiện tại: ${selectedViaInfo.proxyUrl}`
                          : 'http://user:pass@ip:port'
                      }
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-2">
                    <Button type="text" onClick={() => setActiveTab('list')}>Quay lại</Button>
                    <Button
                      type="primary"
                      loading={updating}
                      disabled={!targetUid.trim() || (cookieInputMode === 'xs_only' ? !xsOnlyInput.trim() : !fullReady || uidMismatch)}
                      onClick={handleDoUpdate}
                    >
                      Kiểm tra & lưu
                    </Button>
                  </div>
                </div>
              ),
            },
            {
              key: 'check',
              label: (
<span>Kiểm tra Cookie</span>
              ),
              children: (
                <div className="space-y-4 pt-1">
                  <p className="text-[13px] text-slate-400 leading-relaxed m-0">
                    Kiểm tra một Cookie còn sống, hết hạn hay bị checkpoint. Không lưu gì vào hệ thống.
                  </p>

                  <div>
                    <label className="block text-[12px] text-slate-400 mb-1.5">Cookie</label>
                    <TextArea
                      rows={4}
                      value={testCookieInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        const parsed = parseFacebookCookie(val);
                        if (parsed.isJson) {
                          setTestCookieInput(parsed.cookieString);
                          message.success(`Phát hiện JSON Cookie (${parsed.cookieCount} cookie)`);
                        } else {
                          setTestCookieInput(val);
                        }
                      }}
                      placeholder="Dán chuỗi Cookie Facebook hoặc JSON Cookie-Editor vào đây"
                      className="font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] text-slate-400 mb-1.5">
                      Proxy <span className="text-slate-500">· không bắt buộc</span>
                    </label>
                    <Input
                      value={testProxyInput}
                      onChange={(e) => setTestProxyInput(e.target.value.trim())}
                      placeholder="http://user:pass@ip:port"
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <Button
                      type="text"
                      loading={isCheckingHealth}
                      onClick={() => runHealthCheck()}
                      className="!text-slate-400"
                    >
                      Kiểm tra tất cả Via
                    </Button>
                    <Button
                      type="primary"
                      loading={testingStandalone}
                      disabled={!testCookieInput.trim()}
                      onClick={async () => {
                        setTestingStandalone(true);
                        setStandaloneResult(null);
                        try {
                          const res = await runHealthCheck(testCookieInput.trim(), undefined, testProxyInput.trim());
                          if (res?.vias?.[0]) {
                            setStandaloneResult(res.vias[0]);
                          }
                        } finally {
                          setTestingStandalone(false);
                        }
                      }}
                    >
                      Kiểm tra
                    </Button>
                  </div>

                  {standaloneResult && (
                    <div
                      className="apple-list px-4 py-3"
                    >
                      {(() => {
                        const st = standaloneResult.status;
                        const unknown = !standaloneResult.isLive && st !== 'EXPIRED' && st !== 'CHECKPOINT';
                        const dot = standaloneResult.isLive ? 'bg-emerald-400' : unknown ? 'bg-slate-400' : st === 'CHECKPOINT' ? 'bg-amber-400' : 'bg-rose-400';
                        const text = standaloneResult.isLive
                          ? 'Cookie còn sống'
                          : unknown
                          ? 'Không kiểm tra được (lỗi mạng hoặc proxy)'
                          : st === 'CHECKPOINT'
                          ? 'Bị checkpoint'
                          : 'Cookie hết hạn';
                        return (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`h-2 w-2 rounded-full ${dot}`} />
                            <span className="text-[14px] font-medium text-slate-100">{text}</span>
                            {standaloneResult.name && (
                              <span className="text-[13px] text-slate-300">· {standaloneResult.name}</span>
                            )}
                            {standaloneResult.uid && (
                              <span className="text-[12px] font-mono text-slate-500">{standaloneResult.uid}</span>
                            )}
                          </div>
                        );
                      })()}
                      {standaloneResult.error && (
                        <div className="text-[12px] text-slate-400 mt-1.5 leading-relaxed pl-4">
                          {standaloneResult.error}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>
    </Modal>
  );
};

export default CookieAlertProvider;
