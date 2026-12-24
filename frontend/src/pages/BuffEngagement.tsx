import React, { lazy, Suspense, useState } from 'react';
import { Button, Tabs, Modal, Tooltip } from 'antd';
import { PlayCircleOutlined, CheckCircleFilled, StopOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { WORKER_BASE_URL } from '../config/axios';
import type { ViaView } from './ViaManagementPage';
import { TableSkeleton, PageSkeleton } from '../components/common/SaaSLoadingSkeleton';

// Code-splitting with React.lazy for the large admin modules
const PostHunterTab = lazy(() => import('../components/buff/PostHunterTab'));
const PostScanTab = lazy(() => import('../components/buff/PostScanTab'));
const BuffQueueTab = lazy(() => import('../components/buff/BuffQueueTab'));
const ViaManagementPage = lazy(() => import('./ViaManagementPage'));
/** Three menu items served by one mounted page, so switching between them keeps its state */
const VIA_VIEWS: Record<string, ViaView> = {
  'via-management': 'via',
  'fanpage-management': 'fanpage',
  'avatar-management': 'avatar',
};
const SystemSettingsPage = lazy(() => import('./SystemSettingsPage'));
const LicenseManagementPage = lazy(() => import('./LicenseManagementPage'));

const MonitorFormModal = lazy(() => import('../features/buff/components/MonitorFormModal'));
const ViaHealthModal = lazy(() => import('../features/buff/components/ViaHealthModal'));
const LogDetailModal = lazy(() => import('../features/buff/components/LogDetailModal'));
const ManagePagesModal = lazy(() => import('../features/buff/components/ManagePagesModal'));
const HistoryTab = lazy(() => import('../features/buff/components/HistoryTab'));
const RunningTab = lazy(() => import('../features/buff/components/RunningTab'));
const ResumeBuffModal = lazy(() => import('../features/buff/components/ResumeBuffModal'));
const AiSeedingModal = lazy(() => import('../features/buff/components/AiSeedingModal'));
const OverviewTab = lazy(() => import('../features/buff/components/OverviewTab'));
const CreateBuffTab = lazy(() => import('../features/buff/components/CreateBuffTab'));
import { useBuffEngagementController } from '../features/buff/hooks/useBuffEngagementController';


export interface BuffEngagementProps {
  activeTabKey?: string;
  onTabChange?: (key: string) => void;
  onOpenViaManager?: () => void;
  onOpenSettings?: () => void;
  isExternalSettingsOpen?: boolean;
  onCloseExternalSettings?: () => void;
  dbStatus?: any;
  onCheckDb?: () => void;
  onStatsUpdate?: (stats: {
    queueCount: number;
    historyCount: number;
    monitorsCount: number;
    accountsCount: number;
  }) => void;
}

export default function BuffEngagement(props: BuffEngagementProps = {}) {
  const [capacityModalOpen, setCapacityModalOpen] = useState(false);
  const controller = useBuffEngagementController(props);
  const {
    message,
    openCookieAlertModal,
    activeTabKey,
    setActiveTabKey,
    selectedAccountId,
    setSelectedAccountId,
    targetPostUrl,
    setTargetPostUrl,
    selectedReaction,
    setSelectedReaction,
    scannedPages,
    setActorMode,
    delayMs,
    isAiGeneratingComments,
    aiPostPrompt,
    setAiPostPrompt,
    aiTone,
    setAiTone,
    aiCount,
    setAiCount,
    avatarCacheMap,
    autoBuffProgress,
    runningTargetInfo,
    liveLogs,
    runTiming,
    buffMode,
    setBuffMode,
    engagementMode,
    commentListText,
    setCommentListText,
    parsedCommentLines,
    queueItems,
    fetchBuffQueue,
    setRunMode,
    handleRunNowQueueTask,
    handleStopQueueTask,
    handleRemoveQueueTask,
    handleClearCompletedQueue,
    handleClearAllQueue,
    handleRetryQueueTask,
    monitors,
    hunterWaiting,
    postHunterPaused,
    fetchBuffMonitors,
    isMonitorModalOpen,
    setIsMonitorModalOpen,
    monitorModalTarget,
    viaHealthResults,
    isHealthModalOpen,
    setIsHealthModalOpen,
    bmOverview,
    fetchBmOverview,
    systemSettings,
    setSystemSettings,
    savingSettings,
    testingTelegram,
    deadViaList,
    handleSaveSettings,
    handleTestTelegram,
    handleEmergencyStop,
    handleResumeSystem,
    handleOpenAddMonitorModal,
    handleDeleteMonitor,
    handleTogglePostHunterPaused,
    handleToggleMonitor,
    handleScanNowMonitor,
    aiStudioModalOpen,
    setAiStudioModalOpen,
    selectedNiche,
    setSelectedNiche,
    handleGenerateAiComments,
    buffLogs,
    setBuffLogs,
    buffLogsLoading,
    loadingLogDetailId,
    handleViewLogDetail,
    reloadBuffLogs,
    logSearchQuery,
    setLogSearchQuery,
    selectedLogDetail,
    setSelectedLogDetail,
    setBatchLinksText,
    setBatchLikesPerOrder,
    batchLinkConcurrency,
    batchOrders,
    setBatchOrders,
    isBatchRunning,
    managePagesModalOpen,
    setManagePagesModalOpen,
    targetViaForModal,
    setTargetViaForModal,
    loadingAccounts,
    refetchAccounts,
    accounts,
    fbAccounts,
    modalViaAccount,
    currentModalPages,
    handleOpenManagePages,
    handleSavePagesForTargetVia,
    handleDeletePageForTargetVia,
    handleClearPagesForTargetVia,
    handleStopAutoBuff,
    isResumingRemaining,
    resumeModalOpen,
    setResumeModalOpen,
    resumeTargetUrl,
    resumeDoneLikes,
    resumeTargetLikes,
    resumeMissingLikes,
    setResumeMissingLikes,
    resumeReaction,
    setResumeReaction,
    handleResumeRemaining,
    handleConfirmResume,
    handleStartNewCampaign,
    handleRefillSingleOrder,
    handleRefillBatchIncomplete,
    isAnyBuffRunning,
    isBuffTab,
    emergencyStopButton,
  } = controller;

  const showStopHere = !isBuffTab && isAnyBuffRunning && !bmOverview?.system?.isEmergencyStopped;

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto pb-10">
      {/* Vias to sign in again; on pages without the tab bar, the stop button sits beside it */}
      {(deadViaList.length > 0 || showStopHere) && (
        <div className="flex items-center justify-end gap-3">
          {deadViaList.length > 0 && (
            <div
              title={deadViaList.map((v) => v.viaName || v.uid).join(', ')}
              className="flex min-w-0 flex-1 items-center justify-between gap-3 app-surface px-4 py-2"
            >
              <span className="flex items-center gap-2.5 text-sm font-medium">
                <i className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                {deadViaList.length} Via cần đăng nhập lại</span>
              <Button size="small" type="primary" onClick={() => openCookieAlertModal(deadViaList[0]?.uid)}>
                Cập nhật
              </Button>
            </div>
          )}
          {showStopHere && emergencyStopButton}
        </div>
      )}

      {/* WARNING BANNER WHEN THE SYSTEM IS IN EMERGENCY STOP */}
      {bmOverview?.system?.isEmergencyStopped && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-rose-200 flex items-center justify-between text-xs gap-3 shadow-lg">
          <div className="flex items-center gap-2.5">
            <StopOutlined className="text-rose-400 text-base shrink-0" />
            <strong className="text-sm font-semibold text-rose-200">Đang dừng khẩn cấp</strong>
          </div>
          <Button
            size="small"
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={handleResumeSystem}
            className="bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold shrink-0 rounded-lg"
          >
            Chạy lại ngay
          </Button>
        </div>
      )}

      {/* VIPLIKE RADIANT module navigation */}
      {isBuffTab && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Điều hướng tính năng tương tác"
            className="glass-bar inline-flex gap-0.5 rounded-xl p-[3px] overflow-x-auto max-w-full scrollbar-none"
          >
            {[
              {
                key: 'buff-like',
                label: 'Tạo mới',
                count: 0,
              },
              {
                key: 'buff-running',
                label: 'Tiến độ',
                count: (autoBuffProgress.status === 'RUNNING' || isBatchRunning || queueItems.some((i) => i.status === 'RUNNING')) ? 1 : 0,
                isPulse: (autoBuffProgress.status === 'RUNNING' || isBatchRunning || queueItems.some((i) => i.status === 'RUNNING')),
              },
              {
                key: 'buff-queue',
                label: 'Hàng đợi',
                count: queueItems.filter((i) => i.status === 'QUEUED' || i.status === 'RUNNING').length,
              },
              {
                key: 'buff-history',
                label: 'Lịch sử',
                count: 0,
              },
              {
                key: 'buff-hunter',
                label: 'Săn bài',
                count: monitors.length,
              },
            ].map((t) => {
              const active = activeTabKey === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTabKey(t.key)}
                  className={`group relative px-4 py-[7px] rounded-[9px] text-sm font-medium transition-all duration-150 cursor-pointer select-none flex items-center gap-1.5 outline-none focus:outline-none shrink-0 ${
                    active
                      ? 'bg-white/[0.26] text-white font-semibold'
                      : 'text-white hover:bg-white/[0.12]'
                  }`}
                >
                  <span>{t.label}</span>

                  {t.isPulse && (
                    <span className="relative flex h-2 w-2 ml-0.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
                    </span>
                  )}

                  {t.count > 0 && !t.isPulse && (
                    <span
                      className={`ml-0.5 text-xs tabular-nums leading-none ${
                        active
                          ? 'text-slate-500'
                          : 'text-white/70'
                      }`}
                    >
                      {t.count > 999 ? '999+' : t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right side: emergency stop while running */}
          <div className="flex items-center gap-2 shrink-0">
            {isAnyBuffRunning && !bmOverview?.system?.isEmergencyStopped && emergencyStopButton}
          </div>
        </div>
      )}

      <Tabs
        activeKey={VIA_VIEWS[activeTabKey] ? 'via-management' : activeTabKey}
        onChange={(k) => setActiveTabKey(k)}
        renderTabBar={() => null}
        animated={false}
        destroyOnHidden={false}
        tabBarExtraContent={<span className="text-xs text-slate-400">{fbAccounts.length} nick · {scannedPages.length} Page</span>}
        items={[
          {
            key: 'overview',
            label: 'Tổng quan',
            children: (
              <Suspense fallback={<PageSkeleton />}>
                <OverviewTab
                  active={activeTabKey === 'overview'}
                  queueItems={queueItems}
                  overview={bmOverview}
                  onOpenCapacity={() => setCapacityModalOpen(true)}
                  onOpen={setActiveTabKey}
                />
              </Suspense>
            ),
          },
          {
            key: 'buff-like',
            label: 'Like & bình luận',
            children: (
              <Suspense fallback={<PageSkeleton />}>
                <CreateBuffTab controller={controller} />
              </Suspense>
            ),
          },
          {
            key: 'buff-running',
            label: (
              <span className="flex items-center gap-1.5">
                <PlayCircleOutlined className="text-blue-400" />
                <span>Tiến độ trực tiếp</span>
                {(autoBuffProgress.status === 'RUNNING' || isBatchRunning || queueItems.some((i) => i.status === 'RUNNING')) && (
                  <span className="relative flex h-2 w-2 ml-0.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
                  </span>
                )}
              </span>
            ),
            children: (
              <Suspense fallback={<TableSkeleton rows={4} columns={3} />}>
                <RunningTab
                  autoBuffProgress={autoBuffProgress}
                  runTiming={runTiming}
                  runningTargetInfo={runningTargetInfo}
                  liveLogs={liveLogs}
                  avatarCacheMap={avatarCacheMap}
                  buffLogs={buffLogs}
                  queueItems={queueItems}
                  batchOrders={batchOrders}
                  setBatchOrders={setBatchOrders}
                  batchLinkConcurrency={batchLinkConcurrency}
                  isBatchRunning={isBatchRunning}
                  isResumingRemaining={isResumingRemaining}
                  buffMode={buffMode}
                  setBuffMode={setBuffMode}
                  delayMs={delayMs}
                  engagementMode={engagementMode}
                  selectedAccountId={selectedAccountId}
                  setSelectedAccountId={setSelectedAccountId}
                  selectedReaction={selectedReaction}
                  targetPostUrl={targetPostUrl}
                  setActiveTabKey={setActiveTabKey}
                  setActorMode={setActorMode}
                  setBatchLikesPerOrder={setBatchLikesPerOrder}
                  setBatchLinksText={setBatchLinksText}
                  handleOpenManagePages={handleOpenManagePages}
                  handleRefillBatchIncomplete={handleRefillBatchIncomplete}
                  handleRefillSingleOrder={handleRefillSingleOrder}
                  handleResumeRemaining={handleResumeRemaining}
                  handleStartNewCampaign={handleStartNewCampaign}
                  handleStopAutoBuff={handleStopAutoBuff}
                  handleStopBatchBuff={controller.handleStopBatchBuff}
                  handleStopQueueTask={handleStopQueueTask}
                />
              </Suspense>
            ),
          },
          {
            key: 'buff-queue',
            label: (
              <span className="flex items-center gap-1.5">
                <ThunderboltOutlined className="text-amber-400" />
                <span>Hàng đợi tự động</span>
                {queueItems.filter((i) => i.status === 'QUEUED' || i.status === 'RUNNING').length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-md text-[10px] bg-amber-500/20 text-amber-300 font-mono font-bold border border-amber-500/40">
                    {queueItems.filter((i) => i.status === 'QUEUED' || i.status === 'RUNNING').length}
                  </span>
                )}
              </span>
            ),
            children: (
              <Suspense fallback={<TableSkeleton rows={5} columns={4} />}>
                <BuffQueueTab
                  workerBaseUrl={WORKER_BASE_URL}
                  queueItems={queueItems}
                  fbAccounts={fbAccounts}
                  scannedPages={scannedPages}
                  onRefresh={fetchBuffQueue}
                  onRunNow={handleRunNowQueueTask}
                  onRetry={handleRetryQueueTask}
                  onStop={handleStopQueueTask}
                  onRemove={handleRemoveQueueTask}
                  onClearCompleted={handleClearCompletedQueue}
                  onClearAll={handleClearAllQueue}
                  onEmergencyStop={handleEmergencyStop}
                  onResume={handleResumeSystem}
                  isEmergencyStopped={Boolean(bmOverview?.system?.isEmergencyStopped)}
                  quietHoursStatus={bmOverview?.system?.quietHoursStatus}
                  totalAvailablePages={scannedPages.length || 50}
                  maxParallelTasks={systemSettings?.maxParallelTasks || 1}
                  onCreateNew={() => {
                    setRunMode('QUEUE');
                    setActiveTabKey('buff-like');
                  }}
                  onViewHistory={(url) => {
                    if (url) {
                      const cleanUrl = url.trim().replace(/\/+$/, '');
                      setLogSearchQuery(cleanUrl);
                    }
                    reloadBuffLogs(false);
                    setActiveTabKey('buff-history');
                  }}
                />
              </Suspense>
            ),
          },
          {
            key: 'buff-history',
            label: (
              <span className="flex items-center gap-1.5">
                <CheckCircleFilled className="text-emerald-400" />
                <span>Lịch sử tương tác ({buffLogs.length})</span>
              </span>
            ),
            children: (
              <Suspense fallback={<TableSkeleton rows={5} columns={4} />}>
                <HistoryTab
                  buffLogs={buffLogs}
                  setBuffLogs={setBuffLogs}
                  buffLogsLoading={buffLogsLoading}
                  reloadBuffLogs={reloadBuffLogs}
                  handleViewLogDetail={handleViewLogDetail}
                  loadingLogDetailId={loadingLogDetailId}
                  logSearchQuery={logSearchQuery}
                  setLogSearchQuery={setLogSearchQuery}
                  onGoCreate={() => setActiveTabKey('buff-like')}
                  onBuffAgain={(log) => {
                    setTargetPostUrl(log.targetUrl);
                    setSelectedReaction(log.reactionType);
                    setActiveTabKey('buff-like');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    message.info('Đã nạp lại link vào form. Page đã like sẽ tự được bỏ qua.');
                  }}
                />
              </Suspense>
            ),
          },
          {
            key: 'buff-hunter',
            label: `Săn bài (${monitors.length})`,
            children: (
              <Suspense fallback={<TableSkeleton rows={4} columns={3} />}>
                <PostHunterTab
                  workerBaseUrl={WORKER_BASE_URL}
                  monitors={monitors as any}
                  queueItems={queueItems}
                  hunterWaiting={hunterWaiting}
                  postHunterPaused={postHunterPaused}
                  onTogglePostHunterPaused={handleTogglePostHunterPaused}
                  autoBuffOwnPosts={Boolean(bmOverview?.system?.autoBuffOwnPosts)}
                  maxPagesPerPost={Number(bmOverview?.system?.maxPagesPerPost) || 60}
                  bmOverview={bmOverview}
                  onRefresh={fetchBuffMonitors}
                  onAdd={(url) => handleOpenAddMonitorModal(undefined, url)}
                  onEdit={(m) => handleOpenAddMonitorModal(m as any)}
                  onToggle={handleToggleMonitor}
                  onDelete={handleDeleteMonitor}
                  onScanNow={handleScanNowMonitor}
                  onQueueUrl={(url) => {
                    setTargetPostUrl(url);
                    setActiveTabKey('buff-like');
                  }}
                  onOpenQueue={() => setActiveTabKey('buff-queue')}
                  onOpenSettings={() => {
                    setActiveTabKey('system-settings');
                  }}
                />
              </Suspense>
            ),
          },
          {
            key: 'post-scan',
            label: 'Quét bài',
            children: (
              <Suspense fallback={<TableSkeleton rows={4} columns={3} />}>
                <PostScanTab
                  workerBaseUrl={WORKER_BASE_URL}
                  onBuffUrl={(url, caption) => {
                    setTargetPostUrl(url);
                    if (caption && caption.trim()) {
                      setAiPostPrompt(caption.trim().slice(0, 600));
                    }
                    setActiveTabKey('buff-like');
                  }}
                  onMonitorUrl={(url) => {
                    setActiveTabKey('buff-hunter');
                    handleOpenAddMonitorModal(undefined, url);
                  }}
                  onOpenQueue={() => setActiveTabKey('buff-queue')}
                />
              </Suspense>
            ),
          },
          {
            key: 'via-management',
            label: 'Via & Fanpage',
            children: (
              <Suspense fallback={<PageSkeleton title="Đang tải Via & Fanpage..." />}>
                <ViaManagementPage
                  accounts={accounts as any[]}
                  loading={loadingAccounts}
                  onRefresh={() => {
                    refetchAccounts();
                    fetchBmOverview();
                  }}
                  dbStatus={props.dbStatus}
                  onCheckDb={props.onCheckDb}
                  onNavigateToBuff={() => setActiveTabKey('buff-like')}
                  view={VIA_VIEWS[activeTabKey] || 'via'}
                  onChangeView={(view) => setActiveTabKey(`${view}-management`)}
                />
              </Suspense>
            ),
          },
          {
            key: 'system-settings',
            label: 'Cấu hình & Telegram',
            children: (
              <Suspense fallback={<PageSkeleton title="Đang tải cấu hình hệ thống..." />}>
                <SystemSettingsPage
                  systemSettings={systemSettings}
                  setSystemSettings={setSystemSettings}
                  savingSettings={savingSettings}
                  onSaveSettings={handleSaveSettings}
                  testingTelegram={testingTelegram}
                  onTestTelegram={handleTestTelegram}
                  bmOverview={bmOverview}
                  onEmergencyStop={handleEmergencyStop}
                  onResumeSystem={handleResumeSystem}
                />
              </Suspense>
            ),
          },
          {
            key: 'license-management',
            label: 'Cho thuê & Bản quyền',
            children: (
              <Suspense fallback={<PageSkeleton title="Đang tải quản lý bản quyền..." />}>
                <LicenseManagementPage />
              </Suspense>
            ),
          },
        ]}
      />


      {/* Lazy-loaded modals: mounted & downloaded only when opened */}
      <Suspense fallback={null}>
        {selectedLogDetail && (
          <LogDetailModal
            log={selectedLogDetail}
            onClose={() => setSelectedLogDetail(null)}
            onReuse={(log) => {
              setTargetPostUrl(log.targetUrl);
              setSelectedReaction(log.reactionType);
              setSelectedLogDetail(null);
              setActiveTabKey('buff-like');
              message.info('Đã nạp lại bài vào form để chạy tiếp.');
            }}
          />
        )}

        {managePagesModalOpen && (
          <ManagePagesModal
            managePagesModalOpen={managePagesModalOpen}
            onClose={() => setManagePagesModalOpen(false)}
            fbAccounts={fbAccounts}
            targetViaForModal={targetViaForModal}
            setTargetViaForModal={setTargetViaForModal}
            modalViaAccount={modalViaAccount}
            currentModalPages={currentModalPages}
            handleSavePagesForTargetVia={handleSavePagesForTargetVia}
            handleDeletePageForTargetVia={handleDeletePageForTargetVia}
            handleClearPagesForTargetVia={handleClearPagesForTargetVia}
          />
        )}

        {aiStudioModalOpen && (
          <AiSeedingModal
            aiStudioModalOpen={aiStudioModalOpen}
            onClose={() => setAiStudioModalOpen(false)}
            selectedNiche={selectedNiche}
            setSelectedNiche={setSelectedNiche}
            commentListText={commentListText}
            setCommentListText={setCommentListText}
            parsedCommentLines={parsedCommentLines}
            aiPostPrompt={aiPostPrompt}
            setAiPostPrompt={setAiPostPrompt}
            aiTone={aiTone}
            setAiTone={setAiTone}
            aiCount={aiCount}
            setAiCount={setAiCount}
            isAiGeneratingComments={isAiGeneratingComments}
            handleGenerateAiComments={handleGenerateAiComments}
          />
        )}

        {isMonitorModalOpen && (
          <MonitorFormModal
            open={isMonitorModalOpen}
            editing={monitorModalTarget.editing}
            prefillUrl={monitorModalTarget.prefillUrl}
            maxPagesPerPost={systemSettings?.maxPagesPerPost || 150}
            workerBaseUrl={WORKER_BASE_URL}
            onClose={() => setIsMonitorModalOpen(false)}
            onSaved={fetchBuffMonitors}
          />
        )}

        {isHealthModalOpen && (
          <ViaHealthModal
            open={isHealthModalOpen}
            results={viaHealthResults}
            onClose={() => setIsHealthModalOpen(false)}
          />
        )}

        {resumeModalOpen && (
          <ResumeBuffModal
            resumeModalOpen={resumeModalOpen}
            onClose={() => setResumeModalOpen(false)}
            resumeTargetUrl={resumeTargetUrl}
            resumeDoneLikes={resumeDoneLikes}
            resumeTargetLikes={resumeTargetLikes}
            resumeMissingLikes={resumeMissingLikes}
            setResumeMissingLikes={setResumeMissingLikes}
            resumeReaction={resumeReaction}
            setResumeReaction={setResumeReaction}
            isResumingRemaining={isResumingRemaining}
            handleConfirmResume={handleConfirmResume}
          />
        )}
      </Suspense>

      <Modal
        open={capacityModalOpen}
        onCancel={() => setCapacityModalOpen(false)}
        title="Lượt hôm nay"
        footer={[
          <Button key="via" onClick={() => { setCapacityModalOpen(false); setActiveTabKey('via-management'); }}>
            Mở quản lý Via
          </Button>,
          <Button key="close" type="primary" onClick={() => setCapacityModalOpen(false)}>
            Đóng
          </Button>,
        ]}
        width={680}
        className="dark-modal"
      >
        {bmOverview ? (
          <div className="space-y-4 pt-1 text-slate-200 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="text-[11px] text-slate-400">Lượt còn lại hôm nay</div>
                <div className="text-lg font-semibold text-cyan-300 tabular-nums mt-0.5">
                  {(bmOverview.remainingDailyActions ?? 0).toLocaleString('vi-VN')}
                </div>
                <div className="text-[10px] text-slate-500">
                  / {(bmOverview.totalDailyCapacity ?? 0).toLocaleString('vi-VN')} tổng lượt
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="text-[11px] text-slate-400">Đã dùng hôm nay</div>
                <div className="text-lg font-semibold text-slate-100 tabular-nums mt-0.5">
                  {(bmOverview.usedDailyActions ?? 0).toLocaleString('vi-VN')}
                </div>
                <div className="text-[10px] text-slate-500">
                  Tối đa {bmOverview.dailyGovernorLimitPerPage || 25} lượt / Page
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="text-[11px] text-slate-400">Page đã chạm trần ngày</div>
                <div className="text-lg font-semibold text-amber-300 tabular-nums mt-0.5">
                  {bmOverview.exhaustedPagesCount ?? 0}
                </div>
                <div className="text-[10px] text-slate-500">
                  Trên tổng {bmOverview.liveUniquePagesCount ?? 0} Page live
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="text-[11px] text-slate-400">Page đang cách ly</div>
                <div className="text-lg font-semibold text-rose-300 tabular-nums mt-0.5">
                  {bmOverview.totalQuarantinedPages ?? 0}
                </div>
                <div className="text-[10px] text-slate-500">Tự loại khỏi lượt buff</div>
              </div>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {(bmOverview.vias || []).map((v: any) => (
                <div key={v.uid} className="p-3 rounded-lg bg-slate-900/50 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-semibold text-slate-100">
                      {v.displayName || v.viaName || v.uid}{' '}
                      <span className="text-[11px] font-normal text-slate-500">({v.tokenStatus || 'OK'})</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] tabular-nums">
                      <span className="text-slate-300">{v.usablePages ?? 0} Page</span>
                      <span className="text-cyan-300">Còn {(v.remainingActionsToday ?? 0).toLocaleString('vi-VN')} lượt</span>
                      {(v.quarantinedPages || 0) > 0 && (
                        <span className="text-amber-400">{v.quarantinedPages} cách ly</span>
                      )}
                    </div>
                  </div>
                  {Array.isArray(v.quarantinedDetails) && v.quarantinedDetails.length > 0 && (
                    <div className="pt-1.5 border-t border-slate-800/80 space-y-1">
                      <div className="text-[11px] text-amber-300/90">Page lỗi / bị cách ly gần đây:</div>
                      <div className="max-h-24 overflow-y-auto space-y-0.5">
                        {v.quarantinedDetails.map((qp: any) => (
                          <div key={qp.pageId} className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span className="truncate">{qp.pageName} ({qp.pageId})</span>
                            <span className="text-slate-500 shrink-0 truncate max-w-[220px]">{qp.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-slate-400">Chưa có dữ liệu công suất Via.</div>
        )}
      </Modal>


    </div>
  );
}
