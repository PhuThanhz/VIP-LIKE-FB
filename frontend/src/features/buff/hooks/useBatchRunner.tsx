import {
  type AutoBuffResultDetail,
  type BatchOrder,
  type BuffLogEntry,
  type ViaGroup,
  type FanpageItem,
  type SpeedModeKey,
} from '../types';
import { ENGAGEMENT_STORAGE_KEY } from '../constants';
import api, { WORKER_BASE_URL } from '../../../config/axios';
import axios from 'axios';
import {
  groupPagesByVia,
  isFacebookPostUrl,
  playVictoryChime,
  runBuffStream,
  summarizeBuffDetails,
  isDeadViaStatus,
} from '../utils';
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { type MessageInstance } from 'antd/es/message/interface';
import { type NotificationInstance } from 'antd/es/notification/interface';

export interface UseBatchRunnerDeps {
  setViewProgress: Dispatch<SetStateAction<{ total: number; done: number; status: "IDLE" | "RUNNING" | "DONE"; }>>;
  targetViews: number;
  targetViewUrl: string;
  viewConcurrency: number;
  watchTimeSeconds: number;
  message: MessageInstance;
  setTargetPostUrl: Dispatch<SetStateAction<string>>;
  setSelectedReaction: Dispatch<SetStateAction<string>>;
  targetPostUrl: string;
  selectedReaction: string;
  activeCookie: any;
  scanPagesMutation: UseMutationResult<any, any, string, unknown>;
  selectedPageIds: string[];
  autoBuffMutation: UseMutationResult<{ details: AutoBuffResultDetail[]; runTargetUrl: string; runAccountName: any; stopped: boolean; }, any, void, unknown>;
  parsedBatchLinks: string[];
  scannedPages: FanpageItem[];
  selectedPageIdsSet: Set<string>;
  autoFailoverLiveVia: boolean;
  actorMode: "VIAS" | "FANPAGES";
  batchLikesPerOrder: number;
  autoSkipAlreadyLiked: boolean;
  fetchInteractedPageIdsForUrl: (rawUrl: string) => Promise<Set<string>>;
  commentListText: string;
  selectedAccountId: number | "CUSTOM" | "ALL_VIAS";
  fbAccounts: any[];
  setRunTiming: Dispatch<SetStateAction<{ start: number | null; end: number | null }>>;
  setBatchOrders: Dispatch<SetStateAction<BatchOrder[]>>;
  setIsBatchRunning: Dispatch<SetStateAction<boolean>>;
  setIsBatchPaused: Dispatch<SetStateAction<boolean>>;
  batchAbortRef: MutableRefObject<boolean>;
  batchPauseRef: MutableRefObject<boolean>;
  setActiveTabKey: (k: string) => void;
  batchStreamAbortControllersRef: MutableRefObject<Set<AbortController>>;
  delayMs: number;
  speedMode: SpeedModeKey;
  engagementMode: "LIKE_AND_COMMENT" | "LIKE_ONLY" | "COMMENT_ONLY";
  enableShare: boolean;
  enableHumanBehavior: boolean;
  fastSwitch: boolean;
  antiCheckpointGuard: boolean;
  concurrency: number;
  dripFeedMode: boolean;
  dripDurationMinutes: number;
  customerTag?: string;
  addBuffLog: (log: BuffLogEntry) => void;
  batchLinkConcurrency: number;
  batchWaitSeconds: 2;
  notification: NotificationInstance;
  isBatchPaused: boolean;
  setBuffMode: Dispatch<SetStateAction<"SINGLE" | "BATCH">>;
  setSelectedAccountId: Dispatch<SetStateAction<number | "CUSTOM" | "ALL_VIAS">>;
  handleSelectRandomPages: (count: number) => void;
  batchOrders: BatchOrder[];
  setBatchLinksText: Dispatch<SetStateAction<string>>;
  setBatchLikesPerOrder: Dispatch<SetStateAction<number>>;
  queueItems?: any[];
  fetchBuffQueue?: () => Promise<void> | void;
  reloadBuffLogs?: (silent?: boolean) => Promise<void> | void;
}

const ACTIVE_BATCH_STORAGE_KEY = 'viplike_active_batch_id_v1';

function mapQueueTaskToBatchOrder(task: any, fallbackIdx: number): BatchOrder {
  const pageDetails: AutoBuffResultDetail[] = Array.isArray(task.pageDetails)
    ? task.pageDetails.map((d: any) => ({
        pageId: String(d.pageId || ''),
        pageName: d.pageName || `Page ${d.pageId || ''}`,
        viaName: d.viaName,
        status: d.status || 'SUCCESS',
        likeStatus: d.likeStatus,
        commentStatus: d.commentStatus,
        shareStatus: d.shareStatus,
        commentText: d.comment || d.commentText,
        error: d.error || undefined,
      }))
    : [];
  const countedSuccess = pageDetails.filter((d) => d.status === 'SUCCESS').length;
  const successLikes = Number(task.result?.success ?? task.progress?.success ?? countedSuccess) || 0;
  const totalLikesTarget =
    typeof task.targetLikes === 'number' && task.targetLikes > 0
      ? task.targetLikes
      : Number(task.progress?.total) || Math.max(1, successLikes);

  let status: BatchOrder['status'] = 'PENDING';
  if (task.status === 'RUNNING') status = 'RUNNING';
  else if (task.status === 'COMPLETED') status = 'COMPLETED';
  else if (task.status === 'PARTIAL') status = 'PARTIAL';
  else if (task.status === 'STOPPED' || task.status === 'CANCELLED') status = 'PAUSED';
  else if (task.status === 'FAILED' || task.status === 'DEAD_LETTER' || task.status === 'NEEDS_REVIEW') status = 'FAILED';

  const percent =
    status === 'COMPLETED'
      ? 100
      : Math.min(100, Math.round((successLikes / Math.max(1, totalLikesTarget)) * 100));

  const orderIdx = typeof task.batchOrderIndex === 'number' ? task.batchOrderIndex : fallbackIdx;
  return {
    id: orderIdx + 1,
    url: task.targetUrl,
    orderNumber: orderIdx + 1,
    status,
    successLikes,
    totalLikesTarget,
    percent,
    currentRunningPageName: task.status === 'RUNNING' ? task.currentRunningPageName || undefined : undefined,
    error: task.error || undefined,
    details: pageDetails,
  };
}

/** Runs buffs: view buff, Fanpage scan, run a single link now, run in bulk (batch) with pause/stop/top-up */
export function useBatchRunner(deps: UseBatchRunnerDeps) {
  const {
    setViewProgress,
    targetViews,
    targetViewUrl,
    viewConcurrency,
    watchTimeSeconds,
    message,
    setTargetPostUrl,
    setSelectedReaction,
    targetPostUrl,
    selectedReaction,
    activeCookie,
    scanPagesMutation,
    selectedPageIds,
    autoBuffMutation,
    parsedBatchLinks,
    scannedPages,
    selectedPageIdsSet,
    autoFailoverLiveVia,
    actorMode,
    batchLikesPerOrder,
    autoSkipAlreadyLiked,
    fetchInteractedPageIdsForUrl,
    commentListText,
    selectedAccountId,
    fbAccounts,
    setRunTiming,
    setBatchOrders,
    setIsBatchRunning,
    setIsBatchPaused,
    batchAbortRef,
    batchPauseRef,
    setActiveTabKey,
    batchStreamAbortControllersRef,
    delayMs,
    speedMode,
    engagementMode,
    enableShare,
    enableHumanBehavior,
    fastSwitch,
    antiCheckpointGuard,
    concurrency,
    dripFeedMode,
    dripDurationMinutes,
    customerTag = '',
    addBuffLog,
    batchLinkConcurrency,
    batchWaitSeconds,
    notification,
    isBatchPaused,
    setBuffMode,
    setSelectedAccountId,
    handleSelectRandomPages,
    batchOrders,
    setBatchLinksText,
    setBatchLikesPerOrder,
    queueItems = [],
    fetchBuffQueue,
    reloadBuffLogs,
  } = deps;

  const [trackedBatchId, setTrackedBatchId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_BATCH_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  const trackedBatchIdRef = useRef<string | null>(trackedBatchId);
  trackedBatchIdRef.current = trackedBatchId;
  const wasBackendBatchActiveRef = useRef<boolean>(false);

  const persistTrackedBatchId = (id: string | null) => {
    setTrackedBatchId(id);
    trackedBatchIdRef.current = id;
    try {
      if (id) window.localStorage.setItem(ACTIVE_BATCH_STORAGE_KEY, id);
      else window.localStorage.removeItem(ACTIVE_BATCH_STORAGE_KEY);
    } catch {}
  };

  // Auto-discover & sync durable Backend Batch ("Chạy ngay" Batch) across live ticks and browser F5 reloads
  useEffect(() => {
    if (!Array.isArray(queueItems) || queueItems.length === 0) return;

    let activeId = trackedBatchId;
    if (!activeId) {
      const runningBatchTask = queueItems.find(
        (t) => t.batchId && t.source === 'BATCH_RUN_NOW' && (t.status === 'RUNNING' || t.status === 'QUEUED')
      );
      if (runningBatchTask?.batchId) {
        activeId = String(runningBatchTask.batchId);
        persistTrackedBatchId(activeId);
        setBuffMode('BATCH');
      }
    }
    if (!activeId) return;

    const batchTasks = queueItems
      .filter((t) => t.batchId === activeId)
      .sort((a, b) => (a.batchOrderIndex ?? 0) - (b.batchOrderIndex ?? 0));

    if (batchTasks.length === 0) return;

    const mappedOrders = batchTasks.map((t, idx) => mapQueueTaskToBatchOrder(t, idx));
    setBatchOrders(mappedOrders);

    const earliestStart = batchTasks
      .map((t) => Date.parse(t.startedAt || t.addedAt || ''))
      .filter((ms) => Number.isFinite(ms));
    const startMs = earliestStart.length > 0 ? Math.min(...earliestStart) : Date.now();

    const stillActive = batchTasks.some((t) => t.status === 'QUEUED' || t.status === 'RUNNING');
    if (stillActive) {
      wasBackendBatchActiveRef.current = true;
      setIsBatchRunning(true);
      setRunTiming((prev) => ({ start: prev.start || startMs, end: null }));
    } else if (wasBackendBatchActiveRef.current) {
      wasBackendBatchActiveRef.current = false;
      setIsBatchRunning(false);
      setIsBatchPaused(false);
      setRunTiming((prev) => ({ start: prev.start || startMs, end: Date.now() }));
      persistTrackedBatchId(null);
      reloadBuffLogs?.(true);

      const allStopped = batchTasks.every((t) => t.status === 'STOPPED' || t.status === 'CANCELLED');
      if (!allStopped && !batchAbortRef.current) {
        playVictoryChime();
        notification.success({
          message: '🎉 ĐÃ XONG TẤT CẢ LINK!',
          description: `Đã xử lý xong ${batchTasks.length} bài trên Hàng đợi chạy nền. Báo cáo đã lưu vào Lịch sử!`,
          duration: 8,
          placement: 'topRight',
        });
      }
    }
  }, [queueItems, trackedBatchId]);

  // Mutation: Buff View
  const buffViewMutation = useMutation({
    mutationFn: async () => {
      setViewProgress({ total: targetViews, done: 0, status: 'RUNNING' });
      const res = await axios.post(`${WORKER_BASE_URL}/api/buff-view`, {
        targetUrl: targetViewUrl,
        targetViews,
        concurrency: viewConcurrency,
        watchTimeSeconds,
      });
      return res.data;
    },
    onSuccess: (data) => {
      if (data.success && data.result) {
        setViewProgress({ total: targetViews, done: data.result.completed, status: 'DONE' });
        message.success(`Đã buff ${data.result.completed}/${targetViews} view cho video!`);
      }
    },
    onError: (err: any) => {
      setViewProgress((prev) => ({ ...prev, status: 'IDLE' }));
      message.error(`Lỗi buff view: ${err.response?.data?.error || err.message}`);
    },
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ENGAGEMENT_STORAGE_KEY);
      if (!saved) return;
      const data = JSON.parse(saved);
      if (typeof data.targetPostUrl === 'string') setTargetPostUrl(data.targetPostUrl);
      if (typeof data.selectedReaction === 'string') setSelectedReaction(data.selectedReaction);
    } catch {
      window.localStorage.removeItem(ENGAGEMENT_STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(ENGAGEMENT_STORAGE_KEY, JSON.stringify({ targetPostUrl, selectedReaction }));
    } catch {}
  }, [targetPostUrl, selectedReaction]);

  const handleScanPages = () => {
    if (!activeCookie) {
      message.warning('Vui lòng chọn tài khoản hoặc dán Cookie trước khi quét Fanpage!');
      return;
    }
    scanPagesMutation.mutate(activeCookie);
  };

  const handleStartAutoBuff = () => {
    if (!isFacebookPostUrl(targetPostUrl)) {
      message.warning('Vui lòng nhập link bài Facebook hợp lệ (https://facebook.com/...).');
      return;
    }
    if (selectedPageIds.length === 0) {
      message.warning('Vui lòng chọn ít nhất 1 Fanpage.');
      return;
    }
    autoBuffMutation.mutate();
  };

  const handleStartBatchBuff = async () => {
    if (!activeCookie) {
      message.warning('Vui lòng chọn tài khoản hoặc dán Cookie Facebook trước!');
      return;
    }
    if (parsedBatchLinks.length === 0) {
      message.warning('Vui lòng dán ít nhất 1 link Facebook hợp lệ vào danh sách!');
      return;
    }
    if (scannedPages.length === 0) {
      message.warning('Chưa tải Fanpage nào! Bấm "Quét lại danh sách Fanpage" trước.');
      return;
    }

    const rawPages =
      selectedPageIds.length > 0
        ? scannedPages.filter((p) => selectedPageIdsSet.has(p.id))
        : scannedPages;

    const liveAvailablePages = rawPages.filter((p) => !isDeadViaStatus(p.viaStatus));
    const availablePages =
      autoFailoverLiveVia && liveAvailablePages.length > 0 ? liveAvailablePages : rawPages;

    if (availablePages.length === 0) {
      message.warning('Vui lòng chọn ít nhất 1 Fanpage để like!');
      return;
    }

    if (actorMode === 'VIAS' && batchLikesPerOrder > availablePages.length) {
      message.error(
        `Bạn đang chọn tài khoản cá nhân (${availablePages.length} Via), nên mỗi bài tối đa ${availablePages.length} like (mỗi tài khoản cá nhân chỉ like được 1 lần). Chọn "Page" (Fanpage vệ tinh) ở Bước 2 để đạt ${batchLikesPerOrder} like!`
      );
      return;
    }

    const targetLikes = Math.min(batchLikesPerOrder, availablePages.length);
    const commentLines = commentListText.split('\n').map((s) => s.trim()).filter(Boolean);

    // UNIFIED DURABLE BACKEND BATCH ENGINE (for Fanpage mode):
    // Enqueues with HIGH priority + runImmediately so closing/refreshing the browser never drops remaining links!
    if (actorMode === 'FANPAGES') {
      const newBatchId = `batch_${Date.now()}`;
      const isSubsetSelected = selectedPageIds.length > 0 && selectedPageIds.length < scannedPages.length;
      try {
        batchAbortRef.current = false;
        batchPauseRef.current = false;
        const res = await api.post('/buff-queue/batch-add', {
          urls: parsedBatchLinks,
          targetLikes,
          reactionType: selectedReaction,
          enableLike: engagementMode !== 'COMMENT_ONLY',
          enableComment: engagementMode !== 'LIKE_ONLY' && commentLines.length > 0,
          enableShare,
          comments: commentLines,
          speedMode,
          dripFeedMode,
          dripDurationMinutes,
          customerTag: customerTag.trim(),
          cookieString: selectedAccountId === 'ALL_VIAS' ? 'ALL_VIAS' : activeCookie,
          selectedPageIds: isSubsetSelected ? selectedPageIds : null,
          batchId: newBatchId,
          priority: 'HIGH',
          runImmediately: true,
        });

        if (res.data?.success) {
          const allBatchTasks = [
            ...(Array.isArray(res.data.added) ? res.data.added : []),
            ...(Array.isArray(res.data.alreadyQueued) ? res.data.alreadyQueued.map((x: any) => x.task).filter(Boolean) : []),
          ].sort((a, b) => (a.batchOrderIndex ?? 0) - (b.batchOrderIndex ?? 0));

          const initialBackendOrders: BatchOrder[] =
            allBatchTasks.length > 0
              ? allBatchTasks.map((t, idx) => mapQueueTaskToBatchOrder(t, idx))
              : parsedBatchLinks.map((url, idx) => ({
                  id: idx + 1,
                  url,
                  orderNumber: idx + 1,
                  status: 'PENDING',
                  successLikes: 0,
                  totalLikesTarget: targetLikes,
                  percent: 0,
                  details: [],
                }));

          wasBackendBatchActiveRef.current = true;
          persistTrackedBatchId(res.data.batchId || newBatchId);
          setRunTiming({ start: Date.now(), end: null });
          setBatchOrders(initialBackendOrders);
          setIsBatchRunning(true);
          setIsBatchPaused(false);
          setActiveTabKey('buff-running');
          fetchBuffQueue?.();
          message.success(
            `Đã khởi chạy ${parsedBatchLinks.length} bài trên Hàng đợi nền (tắt trình duyệt vẫn tự chạy tiếp)!`
          );
          return;
        }
      } catch (err: any) {
        message.error(err.response?.data?.error || err.message || 'Không khởi chạy được Batch');
        return;
      }
    }

    // Fetch the Pages that already liked each link (supports /share/ too) so only NOT-YET-LIKED Pages are sent
    const perOrderInteractedMap = new Map<string, Set<string>>();
    if (autoSkipAlreadyLiked) {
      await Promise.all(
        Array.from(new Set(parsedBatchLinks)).map(async (url) => {
          const ids = await fetchInteractedPageIdsForUrl(url);
          perOrderInteractedMap.set(url, ids);
        })
      );
    }

    const orderFreshPagesList = parsedBatchLinks.map((url) => {
      const skipIds = perOrderInteractedMap.get(url);
      if (!skipIds || skipIds.size === 0) return availablePages;
      const fresh = availablePages.filter((p) => !skipIds.has(p.id));
      return fresh.length > 0 ? fresh : [];
    });

    const initialOrders: BatchOrder[] = parsedBatchLinks.map((url, idx) => {
      const orderPool = orderFreshPagesList[idx];
      const orderTarget = Math.min(targetLikes, orderPool.length);
      return {
        id: idx + 1,
        url,
        orderNumber: idx + 1,
        status: orderPool.length === 0 ? 'COMPLETED' : 'PENDING',
        successLikes: 0,
        totalLikesTarget: orderTarget,
        percent: orderPool.length === 0 ? 100 : 0,
        details: orderPool.slice(0, orderTarget).map((p) => ({
          pageId: p.id,
          pageName: p.name,
          status: 'WAITING',
          message: 'Đang chờ tới lượt bài này...',
        })),
      };
    });

    const batchAccountName =
      selectedAccountId === 'ALL_VIAS'
        ? `Tất cả Via (${fbAccounts.length} Via)`
        : (fbAccounts as any[]).find((a) => a.id === selectedAccountId)?.pageName || 'Via Facebook';

    const batchStartTime = Date.now();
    setRunTiming({ start: batchStartTime, end: null });
    setBatchOrders(initialOrders);
    setIsBatchRunning(true);
    setIsBatchPaused(false);
    batchAbortRef.current = false;
    batchPauseRef.current = false;
    setActiveTabKey('buff-running');

    const batchLiveId = 'batch_' + Date.now();

    // Rotate Via groups per order based on that order's own not-yet-liked Page list
    const getViaGroupsForOrder = (orderIdx: number) => {
      const orderViaGroups = groupPagesByVia(orderFreshPagesList[orderIdx] || [], activeCookie, batchAccountName);
      if (orderViaGroups.length <= 1) return orderViaGroups;
      const offset = orderIdx % orderViaGroups.length;
      return [...orderViaGroups.slice(offset), ...orderViaGroups.slice(0, offset)];
    };

    const executeSingleOrder = async (i: number, assignedViaGroups: ViaGroup[]) => {
      if (batchAbortRef.current) return;

      while (batchPauseRef.current) {
        if (batchAbortRef.current) return;
        await new Promise((r) => setTimeout(r, 600));
      }
      if (batchAbortRef.current) return;

      setBatchOrders((prev) =>
        prev.map((o, idx) => (idx === i ? { ...o, status: 'RUNNING' } : o))
      );

      const orderUrl = initialOrders[i].url;
      const orderDetails: AutoBuffResultDetail[] = [...(initialOrders[i].details || [])];
      const patchOrderDetail = (pageId: string, patch: Partial<AutoBuffResultDetail>) => {
        const dIdx = orderDetails.findIndex((d) => d.pageId === pageId);
        if (dIdx !== -1) {
          orderDetails[dIdx] = { ...orderDetails[dIdx], ...patch };
        } else {
          orderDetails.push({
            pageId,
            pageName: patch.pageName || 'Page dự phòng',
            viaName: patch.viaName,
            status: patch.status || 'RUNNING',
            likeStatus: patch.likeStatus,
            commentStatus: patch.commentStatus,
            commentText: patch.commentText,
            message: patch.message || '⚡ Tự bù từ nhóm dự phòng để đạt KPI',
            error: patch.error,
          });
        }
      };

      const publishOrder = (patch: Partial<BatchOrder>) => {
        const snapshot = [...orderDetails];
        const successLikes = snapshot.filter((d) => d.status === 'SUCCESS').length;
        setBatchOrders((prev) =>
          prev.map((o, idx) =>
            idx === i
              ? {
                  ...o,
                  successLikes,
                  percent: Math.min(100, Math.round((successLikes / Math.max(1, targetLikes)) * 100)),
                  details: snapshot,
                  ...patch,
                }
              : o
          )
        );
      };

      const controller = new AbortController();
      batchStreamAbortControllersRef.current.add(controller);
      let orderError = '';

      for (let gIdx = 0; gIdx < assignedViaGroups.length; gIdx++) {
        if (controller.signal.aborted || batchAbortRef.current) break;
        const currentSuccess = orderDetails.filter((d) => d.status === 'SUCCESS').length;
        if (currentSuccess >= targetLikes) {
          console.log(`[BatchBuff] 🎯 Order ${i + 1} reached its KPI ${currentSuccess}/${targetLikes} likes. Finishing early!`);
          break;
        }
        const group = assignedViaGroups[gIdx];
        if (gIdx > 0) await new Promise((r) => setTimeout(r, 2000));

        const orderPageViaNameMap = new Map(group.pages.map((p) => [p.id, p.viaName]));
        const resolveOrderViaName = (pageId?: string, evViaName?: string) =>
          evViaName || orderPageViaNameMap.get(String(pageId || '')) || group.viaName;

        try {
          const remainingForOrder = Math.max(1, targetLikes - currentSuccess);
          const result = await runBuffStream(
            {
              sessionId: `${batchLiveId}_o${i}_g${gIdx}`,
              cookieString: group.cookieString,
              targetUrl: orderUrl,
              reactionType: selectedReaction,
              kpiTarget: remainingForOrder,
              totalSelectedCount: targetLikes,
              autoReplenish: false,
              selectedPages: group.pages.map((p, pIdx) => ({
                id: p.id,
                name: p.name,
                viaName: p.viaName || group.viaName,
                isProfile: p.isProfile ?? (actorMode === 'VIAS'),
                comment: commentLines.length > 0 ? commentLines[pIdx % commentLines.length] : '',
              })),
              delayMs,
              speedMode,
              enableLike: engagementMode !== 'COMMENT_ONLY',
              enableComment: engagementMode !== 'LIKE_ONLY' && commentLines.length > 0,
              enableShare,
              enableHumanBehavior,
              fastSwitch,
              cooldownEvery: antiCheckpointGuard ? (speedMode === 'TURBO' ? 40 : speedMode === 'FAST' ? 35 : 25) : 9999,
              cooldownDurationMs: speedMode === 'TURBO' ? 8000 : speedMode === 'FAST' ? 12000 : 16000,
              comments: commentLines,
              concurrency,
              dripFeedMode,
              dripDurationMinutes,
              customerTag: customerTag.trim(),
            },
            (ev) => {
              if (ev.type === 'PAGE_START') {
                const eventViaName = resolveOrderViaName(ev.pageId, ev.viaName);
                if (ev.pageId) orderPageViaNameMap.set(ev.pageId, eventViaName);
                patchOrderDetail(ev.pageId || '', {
                  pageName: ev.pageName,
                  viaName: eventViaName,
                  status: 'RUNNING',
                  message: `[${eventViaName}] Opening post and engaging...`,
                });
                publishOrder({ currentRunningPageName: ev.pageName });
              } else if (ev.type === 'PAGE_FINISH') {
                const eventViaName = resolveOrderViaName(ev.pageId, ev.viaName);
                patchOrderDetail(ev.pageId || '', {
                  pageName: ev.pageName,
                  viaName: eventViaName,
                  status: ev.status,
                  likeStatus: ev.likeStatus,
                  commentStatus: ev.commentStatus,
                  commentText: ev.commentText,
                  message: ev.message,
                  error: ev.error,
                });
                publishOrder({});
                if (summarizeBuffDetails(orderDetails).success >= targetLikes) {
                  controller.abort();
                  axios
                    .post(`${WORKER_BASE_URL}/api/buff-live/stop`, { sessionId: `${batchLiveId}_o${i}_g${gIdx}` })
                    .catch(() => {});
                }
              }
            },
            controller.signal
          );
          for (const d of result.details || []) {
            patchOrderDetail(d.pageId, { ...d, viaName: resolveOrderViaName(d.pageId, d.viaName) });
          }
        } catch (err: any) {
          const stopped = controller.signal.aborted || batchAbortRef.current;
          orderError = stopped ? 'Đã dừng' : err.message;
          for (const p of group.pages) {
            const current = orderDetails.find((d) => d.pageId === p.id);
            if (current && (current.status === 'WAITING' || current.status === 'RUNNING')) {
              patchOrderDetail(p.id, { status: stopped ? 'SKIPPED' : 'ERROR', message: orderError, error: stopped ? undefined : orderError });
            }
          }
          if (stopped) break;
        }
      }

      batchStreamAbortControllersRef.current.delete(controller);

      const counts = summarizeBuffDetails(orderDetails);
      const wasStopped = controller.signal.aborted || batchAbortRef.current;
      const isTargetReached = counts.success >= targetLikes;
      const finalStatus: BatchOrder['status'] = wasStopped
        ? 'PAUSED'
        : isTargetReached
        ? 'COMPLETED'
        : counts.success + counts.alreadyLiked + counts.unverified > 0
        ? 'PARTIAL'
        : 'FAILED';

      const actualOrderPercent = Math.min(100, Math.round((counts.success / Math.max(1, targetLikes)) * 100));

      publishOrder({
        status: finalStatus,
        percent: isTargetReached ? 100 : actualOrderPercent,
        currentRunningPageName: undefined,
        ...(finalStatus === 'FAILED' ? { error: orderError || 'Không Page nào tương tác thành công' } : {}),
      });

      if (orderDetails.some((d) => d.status !== 'WAITING')) {
        const newBatchLog: BuffLogEntry = {
          id: 'log_' + Date.now() + '_' + i + '_' + Math.random().toString(36).substring(2, 9),
          createdAt: new Date().toISOString(),
          type: 'BATCH',
          targetUrl: orderUrl,
          reactionType: selectedReaction,
          totalPages: orderDetails.length,
          successCount: counts.success,
          alreadyLikedCount: counts.alreadyLiked,
          failedCount: counts.failed,
          engagementMode,
          commentCount: counts.comments,
          customerTag: customerTag.trim() || undefined,
          accountName: batchAccountName,
          details: [...orderDetails],
        };
        addBuffLog(newBatchLog);
      }
    };

    // MULTI-WORKER EXECUTION POOL (1 OR 2 LINKS IN PARALLEL):
    const parallelWorkersCount = Math.max(1, Math.min(batchLinkConcurrency, initialOrders.length));
    let nextOrderIdx = 0;

    const workers = Array.from({ length: parallelWorkersCount }, async () => {
      while (nextOrderIdx < initialOrders.length && !batchAbortRef.current) {
        const currentIdx = nextOrderIdx++;
        await executeSingleOrder(currentIdx, getViaGroupsForOrder(currentIdx));
        if (batchWaitSeconds > 0 && nextOrderIdx < initialOrders.length && !batchAbortRef.current) {
          await new Promise((r) => setTimeout(r, batchWaitSeconds * 1000));
        }
      }
    });

    await Promise.all(workers);

    const batchEndTime = Date.now();
    setRunTiming((t) => ({ start: t.start || batchStartTime, end: batchEndTime }));
    setIsBatchRunning(false);
    setIsBatchPaused(false);
    if (batchAbortRef.current) {
      message.info('Đã dừng chạy nhiều link.');
    } else {
      playVictoryChime();
      notification.success({
        message: '🎉 ĐÃ XONG TẤT CẢ LINK!',
        description: `Đã chạy xong ${initialOrders.length} bài trong danh sách (${parallelWorkersCount > 1 ? '2-link parallel mode' : 'chế độ tuần tự'}). Báo cáo chi tiết đã lưu vào lịch sử và gửi Telegram!`,
        duration: 10,
        placement: 'topRight',
      });
    }
  };

  const handlePauseBatchBuff = () => {
    if (isBatchPaused) {
      batchPauseRef.current = false;
      setIsBatchPaused(false);
      message.info('Đang chạy tiếp...');
    } else {
      batchPauseRef.current = true;
      setIsBatchPaused(true);
      message.warning('Sẽ tạm dừng sau khi xong bài hiện tại.');
    }
  };

  const handleStopBatchBuff = () => {
    batchAbortRef.current = true;
    batchPauseRef.current = false;
    batchStreamAbortControllersRef.current.forEach((c) => c.abort());
    batchStreamAbortControllersRef.current.clear();
    setIsBatchPaused(false);
    setBatchOrders((prev) => prev.map((o) => (o.status === 'PENDING' ? { ...o, status: 'PAUSED' } : o)));

    const activeBackendBatchId = trackedBatchIdRef.current;
    if (activeBackendBatchId) {
      wasBackendBatchActiveRef.current = false;
      persistTrackedBatchId(null);
      setIsBatchRunning(false);
      api
        .post('/buff-queue/stop-batch', { batchId: activeBackendBatchId })
        .then(() => fetchBuffQueue?.())
        .catch(() => {});
    } else {
      axios.post(`${WORKER_BASE_URL}/api/buff-live/stop`).catch(() => {});
    }
    message.info('Đang dừng chiến dịch Batch: worker sẽ dừng sau Page hiện tại.');
  };

  const handleRefillSingleOrder = (order: BatchOrder) => {
    const missing = Math.max(0, order.totalLikesTarget - (order.successLikes || 0));
    if (missing <= 0) {
      message.info('Bài này đã đạt đủ mục tiêu like!');
      return;
    }
    setBuffMode('SINGLE');
    setTargetPostUrl(order.url);
    setSelectedAccountId('ALL_VIAS');
    handleSelectRandomPages(missing);
    setActiveTabKey('buff-like');
    message.success(`⚡ Đã chuyển sang chế độ 1 bài và chọn sẵn ${missing} Fanpage từ nhóm LIVE để bù like! Bấm "Bắt đầu tương tác" để chạy.`);
  };

  const handleRefillBatchIncomplete = () => {
    const incompleteOrders = batchOrders.filter(
      (o) => (o.successLikes || 0) < o.totalLikesTarget
    );
    if (incompleteOrders.length === 0) {
      message.success('Mọi bài trong danh sách đã đạt 100% KPI!');
      return;
    }
    const lines = incompleteOrders.map((o) => o.url).join('\n');
    const maxMissing = Math.max(...incompleteOrders.map((o) => o.totalLikesTarget - (o.successLikes || 0)));
    setBuffMode('BATCH');
    setBatchLinksText(lines);
    setBatchLikesPerOrder(maxMissing);
    setSelectedAccountId('ALL_VIAS');
    setActiveTabKey('buff-like');
    message.success(`⚡ Đã nạp ${incompleteOrders.length} bài chưa xong vào danh sách, dùng chế độ Tất cả Via (${fbAccounts.length} Via)! Bấm "Bắt đầu tương tác" để chạy nốt.`);
  };


  return {
    handleScanPages,
    handleStartAutoBuff,
    handleStartBatchBuff,
    handleStopBatchBuff,
    handleRefillSingleOrder,
    handleRefillBatchIncomplete,
  };
}
