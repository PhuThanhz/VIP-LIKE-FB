import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { WORKER_BASE_URL } from '../../../config/axios';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import type { BuffMonitor } from '../types';

/**
 * Shared JSON polling helper:
 * - Sends Weak ETag (If-None-Match) so unchanged data returns a 0-byte 304 Not Modified
 * - Prevents overlapping in-flight requests if the backend is busy
 * - Aborts pending requests on unmount
 * - Skips expensive JSON.stringify diffing whenever the server supplies an ETag
 */
function usePolledResource<T>(
  url: string,
  extract: (data: any) => T | null,
  onCommit: (next: T) => void,
  intervalMs: number
) {
  const lastEtagRef = useRef<string>('');
  const lastJsonRef = useRef<string>('');
  const inFlightRef = useRef<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);
  const extractRef = useRef(extract);
  extractRef.current = extract;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  const refetch = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const headers: Record<string, string> = {};
      if (lastEtagRef.current) {
        headers['If-None-Match'] = lastEtagRef.current;
      }
      const res = await axios.get(url, {
        signal: controller.signal,
        headers,
        validateStatus: (status) => (status >= 200 && status < 300) || status === 304,
      });
      if (res.status === 304) return;

      const etag = res.headers?.['etag'] || res.headers?.['ETag'] || '';
      const next = extractRef.current(res.data);
      if (next !== null) {
        if (etag) {
          if (etag !== lastEtagRef.current) {
            lastEtagRef.current = String(etag);
            commitRef.current(next);
          }
        } else {
          const sig = JSON.stringify(next);
          if (sig !== lastJsonRef.current) {
            lastJsonRef.current = sig;
            commitRef.current(next);
          }
        }
      }
    } catch {
      // Ignore canceled / transient polling errors
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        inFlightRef.current = false;
      }
    }
  }, [url]);

  useEffect(() => {
    refetch();
    return () => {
      abortRef.current?.abort();
      // Let a remount fetch right away instead of waiting for the next interval
      abortRef.current = null;
      inFlightRef.current = false;
    };
  }, [refetch]);

  useVisibleInterval(refetch, intervalMs);
  return refetch;
}

/** Buff queue: every 3s while a post is running, 8s when idle; stops while the tab is hidden */
export function useBuffQueue() {
  const [queueItems, setQueueItems] = useState<any[]>([]);
  const queueHasRunning = queueItems.some((i) => i.status === 'RUNNING');

  const fetchBuffQueue = usePolledResource<any[]>(
    `${WORKER_BASE_URL}/api/buff-queue/list?slim=1`,
    (data) => (data?.success ? data.queue || [] : null),
    setQueueItems,
    queueHasRunning ? 3000 : 8000
  );

  return { queueItems, fetchBuffQueue };
}

/** Post Hunter monitors + global pause flag; every 15s */
export function useBuffMonitors() {
  const [monitors, setMonitors] = useState<BuffMonitor[]>([]);
  const [hunterWaiting, setHunterWaiting] = useState(false);
  const [postHunterPaused, setPostHunterPaused] = useState<boolean>(false);

  const fetchBuffMonitors = usePolledResource<{ waiting: boolean; paused: boolean; monitors: BuffMonitor[] }>(
    `${WORKER_BASE_URL}/api/buff-monitors`,
    (data) =>
      data?.success
        ? { waiting: Boolean(data.hunterWaiting), paused: Boolean(data.postHunterPaused), monitors: data.monitors || [] }
        : null,
    (next) => {
      setMonitors(next.monitors);
      setPostHunterPaused(next.paused);
      setHunterWaiting(next.waiting);
    },
    15000
  );

  return { monitors, hunterWaiting, postHunterPaused, setPostHunterPaused, fetchBuffMonitors };
}

/** Via / BM fleet overview (health, dedupe, system status); every 15s */
export function useBmOverview() {
  const [bmOverview, setBmOverview] = useState<any>(null);

  const fetchBmOverview = usePolledResource<any>(
    `${WORKER_BASE_URL}/api/buff-vias/overview`,
    (data) =>
      data?.success
        ? {
            ...(data.bmHealth || {}),
            antiOverlap: data.antiOverlap || { totalTrackedPosts: 0, totalProtectedInteractions: 0 },
            system: data.system || { isEmergencyStopped: false, telegramConfigured: false },
            stats: data.stats || {},
          }
        : null,
    setBmOverview,
    15000
  );

  return { bmOverview, fetchBmOverview };
}

/** System config (Telegram, speed, Via protection…); loaded once when the page opens */
export function useSystemSettings() {
  const [systemSettings, setSystemSettings] = useState<any>({
    telegramBotToken: '',
    telegramBotTokenMasked: '',
    telegramChatId: '',
    notifyOnViaDead: true,
    notifyOnHunter: true,
    notifyOnBuffDone: true,
    maxDailyPageActions: 25,
  });

  /** What the backend holds: null until loaded */
  const [saved, setSaved] = useState<any>(null);
  const settingsUnsaved = useMemo(() => Boolean(saved) && JSON.stringify(saved) !== JSON.stringify(systemSettings), [saved, systemSettings]);
  const discardSettings = useCallback(() => saved && setSystemSettings(saved), [saved]);

  const fetchSettings = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await axios.get(`${WORKER_BASE_URL}/api/buff-settings`, { signal });
      if (res.data?.success && res.data.settings) {
        setSystemSettings(res.data.settings);
        setSaved(res.data.settings);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSettings(controller.signal);
    return () => controller.abort();
  }, [fetchSettings]);

  return { systemSettings, setSystemSettings, fetchSettings, settingsUnsaved, discardSettings };
}
