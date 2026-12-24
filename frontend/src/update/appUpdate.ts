import { useSyncExternalStore } from 'react';
import { isTauri, startBackend, stopBackend } from '../utils/tauriBridge';

/** One shared state for the sidebar badge, the update dialog and the settings row */
export interface UpdateState {
  phase: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'installing' | 'ready' | 'error';
  version: string;
  notes: string;
  downloaded: number;
  total: number;
  error: string;
  checkedAt: number | null;
  dialogOpen: boolean;
}

const RECHECK_MS = 4 * 3600_000;

let state: UpdateState = {
  phase: 'idle',
  version: '',
  notes: '',
  downloaded: 0,
  total: 0,
  error: '',
  checkedAt: null,
  dialogOpen: false,
};
let handle: any = null;
let started = false;
const listeners = new Set<() => void>();
const patch = (next: Partial<UpdateState>) => {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
};

const busy = () => ['checking', 'downloading', 'installing', 'ready'].includes(state.phase);

/** `quiet` is the background check: it never reports "no network" to the user */
export async function checkForUpdate(quiet = false): Promise<void> {
  if (!isTauri() || busy()) return;
  const before = state.phase;
  patch({ phase: 'checking', error: '' });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (update) {
      const isNew = update.version !== state.version;
      handle = update;
      patch({
        phase: 'available',
        version: update.version,
        notes: update.body || '',
        checkedAt: Date.now(),
        dialogOpen: quiet ? state.dialogOpen || isNew : true,
      });
    } else {
      patch({ phase: 'latest', checkedAt: Date.now() });
    }
  } catch (err) {
    console.warn('[Update] check failed:', err);
    patch(quiet ? { phase: before === 'available' ? 'available' : 'idle' } : { phase: 'error', error: 'Không kiểm tra được. Xem lại mạng rồi thử lại.' });
  }
}

export async function installUpdate(): Promise<void> {
  if (!handle || busy()) return;
  patch({ phase: 'downloading', downloaded: 0, total: 0, error: '' });
  let stopped = false;
  try {
    let downloaded = 0;
    await handle.download((event: any) => {
      if (event.event === 'Started') patch({ total: event.data?.contentLength || 0 });
      if (event.event === 'Progress') {
        downloaded += event.data?.chunkLength || 0;
        patch({ downloaded });
      }
    });
    // Posts keep running while the file downloads. Only the install needs the backend closed:
    // Windows cannot overwrite the bundled node.exe while it runs.
    patch({ phase: 'installing' });
    stopped = true;
    await stopBackend();
    await handle.install();
    patch({ phase: 'ready' });
  } catch (err) {
    console.error('[Update] install failed:', err);
    if (stopped) await startBackend();
    patch({ phase: 'available', error: 'Cập nhật chưa được. App vẫn chạy bản cũ, bạn thử lại sau.' });
  }
}

export async function restartApp(): Promise<void> {
  try {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch {
    patch({ error: 'Không tự mở lại được. Bạn tắt app rồi mở lại giúp nhé.' });
  }
}

export const setUpdateDialog = (dialogOpen: boolean) => patch({ dialogOpen });

/** First check shortly after start, then every few hours: this app stays open for days */
export function startUpdateChecks(): void {
  if (started || !isTauri()) return;
  started = true;
  setTimeout(() => checkForUpdate(true), 3000);
  setInterval(() => checkForUpdate(true), RECHECK_MS);
}

export const useAppUpdate = (): UpdateState =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state
  );
