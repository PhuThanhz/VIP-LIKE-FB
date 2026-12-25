import React, { useEffect, useRef, useState } from 'react';
import { Modal, Segmented, Upload, Button, InputNumber, Progress, message, Avatar, Image, Input, Tooltip, Dropdown } from 'antd';
import {
  DeleteOutlined,
  StopOutlined,
  CameraOutlined,
  ArrowRightOutlined,
  PlusOutlined,
  PictureOutlined,
  LoadingOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  ClockCircleOutlined,
  RobotOutlined,
  ReloadOutlined,
  FolderOpenOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import api, { API_BASE_URL } from '../../config/axios';
import { HWID_KEY, getToken } from '../../auth/session';

export interface AvatarTargetPage {
  id: string;
  name?: string;
}

interface PresetCategory {
  id: string;
  name: string;
  icon?: string;
  items: string[];
}

type PageRunStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'ERROR';
type ImageSource = 'upload' | 'preset' | 'ai' | 'library';

// One image of the server-side library ("Kho ảnh"); `thumb` is a small data URL
interface LibraryItem {
  id: string;
  name?: string;
  thumb?: string;
  usedCount: number;
  lastUsedAt?: number;
  lastPageId?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không đọc được ảnh'));
    img.src = src;
  });
}

// JPEG with the longest side <= 1024px, same proportions; keeps a many-image request far below the server limit
function shrinkToJpeg(img: HTMLImageElement): string {
  const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; // JPEG has no transparency: without this, transparent PNGs turn black
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

// Library upload: shrunk image + a 112px square thumbnail
async function prepareLibraryImage(file: File): Promise<{ name: string; data: string; thumb: string }> {
  const img = await loadImage(await readAsDataUrl(file));
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const data = shrinkToJpeg(img);
  const t = document.createElement('canvas');
  t.width = 112;
  t.height = 112;
  const side = Math.min(w, h);
  t.getContext('2d')!.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 112, 112);
  return { name: file.name, data, thumb: t.toDataURL('image/jpeg', 0.7) };
}

// AI avatar themes (keys match AI_AVATAR_THEMES in backend/avatar-tool.js); CUSTOM = user's own prompt
const AI_THEMES: { id: string; label: string }[] = [
  { id: 'WOMEN_PORTRAIT', label: 'Chân dung nữ' },
  { id: 'MEN_PORTRAIT', label: 'Chân dung nam' },
  { id: 'NATURE', label: 'Phong cảnh' },
  { id: 'PETS', label: 'Thú cưng' },
  { id: 'LOGO', label: 'Logo theo tên trang' },
  { id: 'CUSTOM', label: 'Tự viết mô tả' },
];
// Generating costs money on the user's OpenAI account, so keep each batch small
const AI_MAX_PAGES = 30;
const AI_PARALLEL = 2;

// Shrinks an AI image (1024px PNG, ~2MB) to a 720px JPEG (~100KB) before it is sent to the backend
function toCompactJpeg(dataUrl: string, side = 720): Promise<string> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = side;
      c.height = side;
      const g = c.getContext('2d');
      if (!g) return resolve(dataUrl);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, side, side);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

interface Props {
  open: boolean;
  via: { uid: string; pageName?: string; cookieString?: string; proxyUrl?: string } | null;
  pages: AvatarTargetPage[];
  /** 'via' changes the Via's own profile picture (pages = [the Via]); default changes Fanpages */
  mode?: 'pages' | 'via';
  /** Cache-busting versions for avatars that were changed earlier in this session */
  avatarVersions?: Record<string, number>;
  realAvatars?: Record<string, string>;
  /** Image source selected when the modal opens */
  initialSource?: ImageSource;
  onClose: () => void;
  onDone: (updatedPageIds: string[]) => void;
}

// Current public profile picture of a Fanpage (`v` forces a reload after a change)
function currentAvatarUrl(id: string, v?: number) {
  return `https://graph.facebook.com/${id}/picture?type=large${v ? `&t=${v}` : ''}`;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Vietnamese labels for the sample categories returned by /api/avatars/presets
const PRESET_LABELS: Record<string, string> = {
  RANDOM_MIX: 'Ngẫu nhiên (khuyên dùng)',
  WOMEN_PORTRAIT: 'Chân dung nữ',
  MEN_PORTRAIT: 'Chân dung nam',
  NATURE_AESTHETIC: 'Phong cảnh',
  CUTE_PETS: 'Thú cưng',
};

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const ChangeAvatarModal: React.FC<Props> = ({
  open,
  via,
  pages,
  mode = 'pages',
  avatarVersions = {},
  realAvatars = {},
  initialSource = 'upload',
  onClose,
  onDone,
}) => {
  const isVia = mode === 'via';
  const [source, setSource] = useState<ImageSource>(isVia && initialSource === 'ai' ? 'upload' : initialSource);
  // AI avatars: one generated image per page
  const [aiStatus, setAiStatus] = useState<{ configured: boolean; model?: string } | null>(null);
  const [aiTheme, setAiTheme] = useState('WOMEN_PORTRAIT');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiImages, setAiImages] = useState<Record<string, string>>({});
  const [aiGenerating, setAiGenerating] = useState<Record<string, boolean>>({});
  const [aiErrors, setAiErrors] = useState<Record<string, string>>({});
  const aiCancelRef = useRef(false);
  const aiBusy = Object.values(aiGenerating).some(Boolean);
  // Image library ("Kho ảnh")
  const [library, setLibrary] = useState<LibraryItem[] | null>(null);
  const [libUpload, setLibUpload] = useState<{ done: number; total: number } | null>(null);
  const libQueueRef = useRef<File[]>([]);
  const libFlushTimer = useRef<number | null>(null);
  // Random order among unused images, fixed while the modal is open (so the preview matches the run)
  const libShuffleKey = useRef<Record<string, number>>({});
  const [images, setImages] = useState<string[]>([]);
  const [presets, setPresets] = useState<PresetCategory[]>([]);
  const [presetCategory, setPresetCategory] = useState('RANDOM_MIX');
  const [delaySeconds, setDelaySeconds] = useState(4);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [finished, setFinished] = useState(false);
  const [statusMap, setStatusMap] = useState<Record<string, { status: PageRunStatus; error?: string }>>({});
  const abortRef = useRef<AbortController | null>(null);
  // Versions bumped inside this modal, so a page shows its new avatar right after it succeeds
  const [localVersions, setLocalVersions] = useState<Record<string, number>>({});

  // Reset whenever the modal is opened for a new set of pages
  useEffect(() => {
    if (!open) return;
    setStatusMap({});
    setFinished(false);
    setStopping(false);
  }, [open, pages]);

  const loadLibrary = () =>
    api
      .get('/avatars/library')
      .then((res) => setLibrary(res.data?.items || []))
      .catch(() => {
        setLibrary([]);
        message.error('Không tải được kho ảnh');
      });
  useEffect(() => {
    if (open && source === 'library' && library === null) loadLibrary();
  }, [open, source, library]);

  // Antd calls beforeUpload once per file: collect them, then upload in batches
  const uploadQueuedToLibrary = async () => {
    const files = libQueueRef.current.filter((f) => /^image\/(png|jpe?g|webp)$/.test(f.type));
    const skippedType = libQueueRef.current.length - files.length;
    libQueueRef.current = [];
    if (files.length === 0) {
      if (skippedType) message.warning('Chỉ nhận ảnh PNG, JPG hoặc WEBP');
      return;
    }
    setLibUpload({ done: 0, total: files.length });
    let added = 0;
    let skipped = skippedType;
    try {
      for (let i = 0; i < files.length; i += 10) {
        const batch: { name: string; data: string; thumb: string }[] = [];
        for (const f of files.slice(i, i + 10)) {
          try {
            batch.push(await prepareLibraryImage(f));
          } catch {
            skipped++;
          }
        }
        if (batch.length) {
          const res = await api.post('/avatars/library', { images: batch }, { timeout: 120000 });
          added += res.data?.added || 0;
          skipped += res.data?.skipped || 0;
        }
        setLibUpload({ done: Math.min(files.length, i + 10), total: files.length });
      }
      message.success(`Đã thêm ${added} ảnh vào kho${skipped ? ` (bỏ qua ${skipped} ảnh trùng hoặc lỗi)` : ''}`);
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.message || 'Tải ảnh vào kho thất bại');
    } finally {
      setLibUpload(null);
      loadLibrary();
    }
  };
  const queueLibraryFile = (file: File) => {
    libQueueRef.current.push(file);
    if (libFlushTimer.current) window.clearTimeout(libFlushTimer.current);
    libFlushTimer.current = window.setTimeout(uploadQueuedToLibrary, 300);
    return false;
  };
  const deleteFromLibrary = async (mode: 'ids' | 'used' | 'all', ids: string[] = []) => {
    try {
      const res = await api.post('/avatars/library/delete', { mode, ids });
      if (mode !== 'ids') message.success(`Đã xoá ${res.data?.removed ?? 0} ảnh khỏi kho`);
    } catch (err: any) {
      message.error(err?.response?.data?.error || 'Xoá ảnh thất bại');
    } finally {
      loadLibrary();
    }
  };
  const resetLibraryUsage = async () => {
    try {
      await api.post('/avatars/library/reset-usage');
      message.success('Đã đặt lại: mọi ảnh trong kho được coi là chưa dùng');
    } catch (err: any) {
      message.error(err?.response?.data?.error || 'Thao tác thất bại');
    } finally {
      loadLibrary();
    }
  };

  // Which library image each page gets: unused images first (random order), then the least used
  const libraryPlan = React.useMemo(() => {
    const items = library || [];
    if (!items.length) return {} as Record<string, LibraryItem>;
    for (const it of items) if (!(it.id in libShuffleKey.current)) libShuffleKey.current[it.id] = Math.random();
    const order = [...items].sort(
      (a, b) =>
        a.usedCount - b.usedCount ||
        (a.lastUsedAt || 0) - (b.lastUsedAt || 0) ||
        libShuffleKey.current[a.id] - libShuffleKey.current[b.id]
    );
    return Object.fromEntries(pages.map((p, i) => [p.id, order[i % order.length]])) as Record<string, LibraryItem>;
  }, [library, pages]);
  const libraryUnused = (library || []).filter((it) => it.usedCount === 0).length;

  useEffect(() => {
    if (!open || source !== 'ai' || aiStatus) return;
    api
      .get('/avatars/ai/status')
      .then((res) => setAiStatus({ configured: Boolean(res.data?.configured), model: res.data?.model }))
      .catch(() => setAiStatus({ configured: false }));
  }, [open, source, aiStatus]);

  // Stop queued AI generations when the modal closes
  useEffect(() => {
    if (!open) aiCancelRef.current = true;
  }, [open]);

  const generateOne = async (page: AvatarTargetPage) => {
    setAiGenerating((prev) => ({ ...prev, [page.id]: true }));
    setAiErrors((prev) => ({ ...prev, [page.id]: '' }));
    try {
      const res = await api.post(
        '/avatars/ai/generate',
        { theme: aiTheme === 'CUSTOM' ? 'WOMEN_PORTRAIT' : aiTheme, customPrompt: aiTheme === 'CUSTOM' ? aiPrompt : '', pageName: page.name || '' },
        { timeout: 200000 }
      );
      if (!res.data?.success || !res.data.image) throw new Error(res.data?.error || 'Không tạo được ảnh');
      const compact = await toCompactJpeg(res.data.image);
      setAiImages((prev) => ({ ...prev, [page.id]: compact }));
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Không tạo được ảnh';
      setAiErrors((prev) => ({ ...prev, [page.id]: msg }));
      // A bad key / no credit fails every page the same way: stop the batch
      if (/OPENAI_API_KEY|credit|giới hạn/i.test(msg)) aiCancelRef.current = true;
      return false;
    } finally {
      setAiGenerating((prev) => ({ ...prev, [page.id]: false }));
    }
  };

  const generateAll = (onlyMissing: boolean) => {
    if (aiTheme === 'CUSTOM' && !aiPrompt.trim()) {
      message.warning('Hãy viết mô tả ảnh muốn tạo');
      return;
    }
    const targets = pages.filter((p) => !onlyMissing || !aiImages[p.id]).slice(0, AI_MAX_PAGES);
    if (targets.length === 0) return;
    Modal.confirm({
      title: `Tạo ${targets.length} ảnh bằng ChatGPT?`,
      content: 'Mỗi ảnh tính phí trên tài khoản OpenAI của bạn. Ảnh chỉ được tải lên Facebook khi bạn bấm "Bắt đầu".',
      okText: 'Tạo ảnh',
      cancelText: 'Hủy',
      onOk: async () => {
        aiCancelRef.current = false;
        const queue = [...targets];
        const worker = async () => {
          while (queue.length && !aiCancelRef.current) {
            const page = queue.shift();
            if (page) await generateOne(page);
          }
        };
        await Promise.all(Array.from({ length: Math.min(AI_PARALLEL, targets.length) }, worker));
      },
    });
  };

  useEffect(() => {
    if (!open || source !== 'preset' || presets.length > 0) return;
    api
      .get('/avatars/presets')
      .then((res) => setPresets(res.data?.categories || []))
      .catch(() => message.error('Không tải được thư viện ảnh mẫu'));
  }, [open, source, presets.length]);

  const handleAddFile = async (file: File) => {
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      message.error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP');
      return Upload.LIST_IGNORE;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      message.error(`Ảnh "${file.name}" lớn hơn 5MB`);
      return Upload.LIST_IGNORE;
    }
    let dataUrl: string;
    try {
      dataUrl = shrinkToJpeg(await loadImage(await readAsDataUrl(file)));
    } catch {
      message.error(`Không đọc được ảnh "${file.name}"`);
      return Upload.LIST_IGNORE;
    }
    // A Via has a single profile picture, so a new pick replaces the previous one
    setImages((prev) => (isVia ? [dataUrl] : [...prev, dataUrl]));
    return false; // keep it client-side, do not auto-upload
  };

  const counts = Object.values(statusMap).reduce(
    (acc, s) => {
      if (s.status === 'SUCCESS') acc.success += 1;
      if (s.status === 'ERROR') acc.error += 1;
      return acc;
    },
    { success: 0, error: 0 }
  );
  const doneCount = counts.success + counts.error;

  const handleStart = async () => {
    if (!via?.cookieString) {
      message.error('Via này chưa có cookie Facebook');
      return;
    }
    if (source === 'upload' && images.length === 0) {
      message.warning('Hãy chọn ít nhất 1 ảnh, hoặc chuyển sang "Ảnh mẫu"');
      return;
    }
    if (source === 'library') {
      if (!library || library.length === 0) {
        message.warning('Kho ảnh đang trống, hãy thêm ảnh vào kho trước');
        return;
      }
      if (libUpload) {
        message.warning('Đang tải ảnh vào kho, hãy đợi xong');
        return;
      }
    }
    if (source === 'ai') {
      if (aiBusy) {
        message.warning('Đang tạo ảnh, hãy đợi tạo xong');
        return;
      }
      const missing = pages.filter((p) => !aiImages[p.id]).length;
      if (missing > 0) {
        message.warning(`Còn ${missing} trang chưa có ảnh AI, hãy bấm "Tạo ảnh" trước`);
        return;
      }
    }

    setRunning(true);
    setFinished(false);
    setStopping(false);
    setStatusMap(Object.fromEntries(pages.map((p) => [p.id, { status: 'PENDING' as PageRunStatus }])));

    const controller = new AbortController();
    abortRef.current = controller;
    const succeeded: string[] = [];

    try {
      const token = getToken();
      const hwid = localStorage.getItem(HWID_KEY);
      const response = await fetch(`${API_BASE_URL}/avatars/${isVia ? 'update-via-stream' : 'update-stream'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(hwid ? { 'X-Hardware-HWID': hwid } : {}),
        },
        body: JSON.stringify({
          cookieString: via.cookieString,
          proxyUrl: via.proxyUrl || '',
          viaName: via.pageName || '',
          pages: pages.map((p) => ({
            id: p.id,
            name: p.name || '',
            ...(source === 'ai' && aiImages[p.id] ? { image: aiImages[p.id] } : {}),
            ...(source === 'library' && libraryPlan[p.id] ? { libraryImageId: libraryPlan[p.id].id } : {}),
          })),
          presetCategory,
          customImages: source === 'upload' ? images : [],
          delaySeconds,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        let errText = `Lỗi máy chủ (${response.status})`;
        try {
          const j = await response.json();
          if (j?.error) errText = j.error;
        } catch (_) {}
        throw new Error(errText);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let gotDone = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';
        for (const chunk of chunks) {
          const raw = chunk.match(/^data:\s*(.*)$/m)?.[1];
          if (!raw) continue;
          let evt: any;
          try {
            evt = JSON.parse(raw);
          } catch {
            continue;
          }
          if (evt.type === 'PAGE_START') {
            setStatusMap((prev) => ({ ...prev, [evt.pageId]: { status: 'RUNNING' } }));
          } else if (evt.type === 'PAGE_FINISH') {
            const ok = evt.status === 'SUCCESS';
            if (ok) {
              succeeded.push(String(evt.pageId));
              setLocalVersions((prev) => ({ ...prev, [evt.pageId]: Date.now() }));
            }
            setStatusMap((prev) => ({
              ...prev,
              [evt.pageId]: { status: ok ? 'SUCCESS' : 'ERROR', error: ok ? undefined : evt.error || evt.message },
            }));
          } else if (evt.type === 'ERROR') {
            throw new Error(evt.error || 'Lỗi khi đổi avatar');
          } else if (evt.type === 'DONE') {
            gotDone = true;
            if (evt.stopped) {
              message.info(isVia ? 'Đã dừng đổi avatar Via' : `Đã dừng. Đổi thành công ${evt.updatedCount}/${evt.total} Fanpage`);
            } else if (evt.updatedCount === evt.total) {
              message.success(isVia ? 'Đã đổi avatar cho nick Via' : `Đã đổi avatar cho ${evt.updatedCount} Fanpage`);
            } else {
              message.warning(
                isVia
                  ? 'Đổi avatar Via chưa thành công, xem lỗi bên dưới'
                  : `Đổi thành công ${evt.updatedCount}/${evt.total} Fanpage, xem lỗi bên dưới`
              );
            }
          }
        }
      }
      if (!gotDone) throw new Error('Mất kết nối với máy chủ trước khi xong');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        message.error(err?.message || 'Lỗi khi đổi avatar');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
      setStopping(false);
      setFinished(true);
      // Pages that never started are left as "not run"
      setStatusMap((prev) => {
        const next = { ...prev };
        for (const id of Object.keys(next)) {
          if (next[id].status === 'RUNNING') next[id] = { status: 'ERROR', error: 'Bị dừng giữa chừng' };
        }
        return next;
      });
      if (succeeded.length > 0) onDone(succeeded);
      if (source === 'library') loadLibrary();
    }
  };

  const handleStop = async () => {
    setStopping(true);
    try {
      await api.post('/avatars/stop');
    } catch (_) {
      abortRef.current?.abort();
    }
  };

  const handleClose = () => {
    if (running) {
      message.warning('Đang đổi avatar, hãy bấm Dừng trước khi đóng');
      return;
    }
    onClose();
  };

  const selectedPreset = presets.find((c) => c.id === presetCategory);

  // Same rotation the backend uses (image index = page index modulo the pool), so this preview is exact
  const plannedImage = (index: number): string | undefined => {
    if (source === 'ai') return pages[index] ? aiImages[pages[index].id] : undefined;
    if (source === 'library') return pages[index] ? libraryPlan[pages[index].id]?.thumb : undefined;
    const pool = source === 'upload' ? images : selectedPreset?.items || [];
    return pool.length ? pool[index % pool.length] : undefined;
  };

  const statusPill = (s?: { status: PageRunStatus; error?: string }) => {
    const base = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap';
    switch (s?.status) {
      case 'RUNNING':
        return (
          <span className={`${base} bg-sky-500/15 text-sky-300`}>
            <LoadingOutlined /> Đang đổi
          </span>
        );
      case 'SUCCESS':
        return (
          <span className={`${base} bg-emerald-500/15 text-emerald-300`}>
            <CheckCircleFilled /> Xong
          </span>
        );
      case 'ERROR':
        return (
          <span className={`${base} bg-rose-500/15 text-rose-300`}>
            <CloseCircleFilled /> Lỗi
          </span>
        );
      case 'PENDING':
        return (
          <span className={`${base} bg-white/[0.06] text-slate-400`}>
            <ClockCircleOutlined /> {finished ? 'Chưa chạy' : 'Chờ'}
          </span>
        );
      default:
        return null;
    }
  };

  const hasRun = Object.keys(statusMap).length > 0;
  const showPicker = !running;
  const total = Math.max(1, pages.length);

  const addTile = (
    <Upload
      accept="image/png,image/jpeg,image/webp"
      multiple={!isVia}
      showUploadList={false}
      beforeUpload={handleAddFile}
    >
      <button
        type="button"
        className="w-[72px] h-[72px] rounded-xl border border-dashed border-white/20 hover:border-sky-400/70 hover:bg-sky-400/5 text-slate-400 hover:text-sky-300 flex flex-col items-center justify-center gap-1 transition-colors"
      >
        <PlusOutlined />
        <span className="text-[11px]">{isVia ? 'Đổi ảnh' : 'Thêm ảnh'}</span>
      </button>
    </Upload>
  );

  return (
    <Modal
      open={open}
      onCancel={handleClose}
      maskClosable={!running}
      closable={!running}
      width={560}
      title={
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center text-base">
            <CameraOutlined />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold leading-tight">
              {isVia ? 'Đổi avatar nick Via' : 'Đổi avatar Fanpage'}
            </div>
            <div className="text-xs font-normal text-slate-400 truncate mt-0.5">
              {isVia
                ? via?.pageName || via?.uid
                : `${pages.length} Fanpage${via?.pageName ? ` · Via ${via.pageName}` : ''}`}
            </div>
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs text-slate-500 text-left">
            {running ? 'Đang chạy trên Facebook, đừng tắt backend' : 'Nên thử trước với 1 trang'}
          </span>
          {running ? (
            <Button danger icon={<StopOutlined />} loading={stopping} onClick={handleStop}>
              {stopping ? 'Đang dừng...' : 'Dừng'}
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button onClick={handleClose}>{finished ? 'Đóng' : 'Hủy'}</Button>
              <Button
                type="primary"
                icon={<CameraOutlined />}
                onClick={handleStart}
                disabled={!via?.cookieString || (source === 'ai' && aiBusy)}
              >
                {finished ? 'Chạy lại' : 'Bắt đầu'}
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-5 pt-2">
        {/* 1. Image source */}
        {showPicker && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-slate-200">Ảnh dùng làm avatar</span>
              <Segmented
                size="small"
                value={source}
                onChange={(v) => setSource(v as ImageSource)}
                options={[
                  { label: 'Ảnh của tôi', value: 'upload' },
                  { label: 'Ảnh mẫu', value: 'preset' },
                  ...(isVia ? [] : [{ label: 'Kho ảnh', value: 'library' }, { label: 'Ảnh AI', value: 'ai' }]),
                ]}
              />
            </div>

            {source === 'library' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">
                    {library === null
                      ? 'Đang tải kho ảnh…'
                      : `Kho: ${library.length} ảnh · ${libraryUnused} chưa dùng`}
                    {libUpload ? ` · đang tải lên ${libUpload.done}/${libUpload.total}` : ''}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Upload accept="image/png,image/jpeg,image/webp" multiple showUploadList={false} beforeUpload={queueLibraryFile}>
                      <Button size="small" icon={<PlusOutlined />} loading={Boolean(libUpload)}>
                        Thêm ảnh
                      </Button>
                    </Upload>
                    <Upload
                      accept="image/png,image/jpeg,image/webp"
                      directory
                      multiple
                      showUploadList={false}
                      beforeUpload={queueLibraryFile}
                    >
                      <Button size="small" icon={<FolderOpenOutlined />} disabled={Boolean(libUpload)}>
                        Thêm thư mục
                      </Button>
                    </Upload>
                    <Dropdown
                      trigger={['click']}
                      menu={{
                        items: [
                          { key: 'used', label: 'Xoá các ảnh đã dùng' },
                          { key: 'reset', label: 'Đặt lại: coi mọi ảnh là chưa dùng' },
                          { type: 'divider' },
                          { key: 'all', label: 'Xoá toàn bộ kho', danger: true },
                        ],
                        onClick: ({ key }) => {
                          if (key === 'reset') return resetLibraryUsage();
                          Modal.confirm({
                            title: key === 'all' ? 'Xoá toàn bộ kho ảnh?' : 'Xoá các ảnh đã dùng?',
                            content: 'Ảnh bị xoá khỏi máy chủ, không khôi phục được.',
                            okText: 'Xoá',
                            okButtonProps: { danger: true },
                            cancelText: 'Hủy',
                            onOk: () => deleteFromLibrary(key as 'used' | 'all'),
                          });
                        },
                      }}
                    >
                      <Button size="small" icon={<MoreOutlined />} aria-label="Thêm thao tác kho ảnh" />
                    </Dropdown>
                  </div>
                </div>
                {library && library.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                    {library.map((it) => (
                      <div
                        key={it.id}
                        title={it.usedCount ? `Đã dùng ${it.usedCount} lần` : it.name || ''}
                        className="group relative w-12 h-12 rounded-lg overflow-hidden ring-1 ring-white/10 bg-slate-800"
                      >
                        {it.thumb && (
                          <img src={it.thumb} alt="" className={`w-full h-full object-cover ${it.usedCount ? 'opacity-40' : ''}`} />
                        )}
                        {it.usedCount > 0 && (
                          <span className="absolute bottom-0 inset-x-0 text-[8px] text-center bg-black/60 text-slate-200 leading-tight">
                            đã dùng
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label="Xoá ảnh này khỏi kho"
                          onClick={() => deleteFromLibrary('ids', [it.id])}
                          className="absolute inset-0 bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                        >
                          <DeleteOutlined />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : library !== null ? (
                  <Upload.Dragger
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    showUploadList={false}
                    beforeUpload={queueLibraryFile}
                    className="!rounded-xl"
                  >
                    <div className="py-2 flex flex-col items-center gap-1.5">
                      <FolderOpenOutlined className="text-2xl text-sky-300" />
                      <span className="text-sm text-slate-200">Kéo thả nhiều ảnh vào đây để tạo kho</span>
                      <span className="text-xs text-slate-500">
                        Ảnh được lưu trên máy chủ, mỗi trang lấy một ảnh chưa dùng
                      </span>
                    </div>
                  </Upload.Dragger>
                ) : null}
                {library && library.length > 0 && libraryUnused < pages.length && (
                  <div className="rounded-lg bg-amber-500/10 text-amber-100 text-[11px] px-2.5 py-1.5">
                    Kho chỉ còn {libraryUnused} ảnh chưa dùng cho {pages.length} trang: {pages.length - libraryUnused} trang sẽ
                    dùng lại ảnh đã dùng ít nhất.
                  </div>
                )}
              </div>
            ) : source === 'ai' ? (
              <div className="space-y-3">
                {aiStatus && !aiStatus.configured ? (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs px-3 py-2.5 leading-relaxed">
                    Chưa kết nối ChatGPT. Thêm dòng <code className="text-amber-200">OPENAI_API_KEY=sk-...</code> vào file{' '}
                    <code className="text-amber-200">backend/.env</code> rồi khởi động lại backend.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {AI_THEMES.map((t) => {
                        const active = t.id === aiTheme;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setAiTheme(t.id)}
                            className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                              active
                                ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                                : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-white/25'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                    {aiTheme === 'CUSTOM' && (
                      <Input.TextArea
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        maxLength={800}
                        autoSize={{ minRows: 2, maxRows: 4 }}
                        placeholder="Ví dụ: ảnh chân dung cô gái tóc dài, phong cách Hàn Quốc, nền quán cà phê"
                      />
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-400">
                        {Object.keys(aiImages).length}/{pages.length} trang đã có ảnh
                        {pages.length > AI_MAX_PAGES ? ` · mỗi lần tạo tối đa ${AI_MAX_PAGES} ảnh` : ''}
                        {aiStatus?.model ? ` · ${aiStatus.model}` : ''}
                      </span>
                      <div className="flex gap-2">
                        {aiBusy ? (
                          <Button size="small" danger onClick={() => (aiCancelRef.current = true)}>
                            Dừng tạo
                          </Button>
                        ) : Object.keys(aiImages).length > 0 ? (
                          <>
                            <Button size="small" onClick={() => generateAll(false)}>
                              Tạo lại tất cả
                            </Button>
                            {pages.some((p) => !aiImages[p.id]) && (
                              <Button size="small" type="primary" icon={<RobotOutlined />} onClick={() => generateAll(true)}>
                                Tạo ảnh còn thiếu
                              </Button>
                            )}
                          </>
                        ) : (
                          <Button size="small" type="primary" icon={<RobotOutlined />} onClick={() => generateAll(false)}>
                            Tạo ảnh ({Math.min(pages.length, AI_MAX_PAGES)})
                          </Button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : source === 'upload' ? (
              images.length === 0 ? (
                <Upload.Dragger
                  accept="image/png,image/jpeg,image/webp"
                  multiple={!isVia}
                  showUploadList={false}
                  beforeUpload={handleAddFile}
                  className="!rounded-xl"
                >
                  <div className="py-2 flex flex-col items-center gap-1.5">
                    <PictureOutlined className="text-2xl text-sky-300" />
                    <span className="text-sm text-slate-200">Kéo thả ảnh vào đây hoặc bấm để chọn</span>
                    <span className="text-xs text-slate-500">
                      PNG, JPG, WEBP · tối đa 5MB
                      {isVia ? '' : ' · chọn nhiều ảnh thì mỗi trang nhận một ảnh khác nhau'}
                    </span>
                  </div>
                </Upload.Dragger>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {images.map((src, idx) => (
                    <div key={idx} className="group relative w-[72px] h-[72px] rounded-xl overflow-hidden ring-1 ring-white/10">
                      <img src={src} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        aria-label="Bỏ ảnh này"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute inset-0 bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >
                        <DeleteOutlined />
                      </button>
                    </div>
                  ))}
                  {addTile}
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(presets.length ? presets : []).map((c) => {
                    const active = c.id === presetCategory;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setPresetCategory(c.id)}
                        className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {c.icon} {PRESET_LABELS[c.id] || c.name}
                      </button>
                    );
                  })}
                </div>
                {selectedPreset && (
                  <div className="flex items-center">
                    <div className="flex -space-x-2">
                      {selectedPreset.items.slice(0, 7).map((src) => (
                        <Avatar key={src} src={src} size={36} className="ring-2 ring-[#1b2130]" />
                      ))}
                    </div>
                    <span className="text-xs text-slate-400 ml-3">{selectedPreset.items.length} ảnh, xoay vòng theo trang</span>
                  </div>
                )}
              </div>
            )}

            {pages.length > 1 && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Nghỉ giữa mỗi trang</span>
                <InputNumber
                  min={1}
                  max={60}
                  value={delaySeconds}
                  onChange={(v) => setDelaySeconds(Number(v) || 4)}
                  size="small"
                  style={{ width: 64 }}
                />
                <span>giây</span>
              </div>
            )}
          </section>
        )}

        {/* 2. Progress summary */}
        {hasRun && (
          <section className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">
                {running ? 'Đang đổi avatar…' : counts.error > 0 ? 'Đã chạy xong, có lỗi' : 'Đã chạy xong'}
              </span>
              <span className="text-slate-400 tabular-nums">
                {doneCount}/{pages.length}
                {counts.success > 0 && <span className="text-emerald-300"> · {counts.success} xong</span>}
                {counts.error > 0 && <span className="text-rose-300"> · {counts.error} lỗi</span>}
              </span>
            </div>
            <Progress
              percent={Math.round((doneCount / total) * 100)}
              success={{ percent: Math.round((counts.success / total) * 100) }}
              showInfo={false}
              size="small"
              status={running ? 'active' : undefined}
              strokeColor={counts.error > 0 && !running ? '#fb7185' : undefined}
            />
          </section>
        )}

        {/* 3. Before → after per page */}
        <section className="space-y-2">
          <div className="text-[13px] font-medium text-slate-200">Xem trước</div>
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            <Image.PreviewGroup>
              {pages.map((p, idx) => {
                const s = statusMap[p.id];
                const next = plannedImage(idx);
                return (
                  <div key={p.id} className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col items-center gap-1">
                        <Image
                          src={realAvatars[p.id] || currentAvatarUrl(p.id, localVersions[p.id] || avatarVersions[p.id])}
                          referrerPolicy="no-referrer"
                          width={48}
                          height={48}
                          className="rounded-full object-cover ring-1 ring-white/10"
                          fallback="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48'><rect width='48' height='48' fill='%23334155'/></svg>"
                        />
                        <span className="text-[10px] text-slate-500">Hiện tại</span>
                      </div>
                      <ArrowRightOutlined className="text-slate-500 -mt-4" />
                      <div className="flex flex-col items-center gap-1">
                        {source === 'ai' && aiGenerating[p.id] ? (
                          <div className="w-12 h-12 rounded-full bg-violet-500/10 border border-violet-400/40 flex items-center justify-center text-violet-300">
                            <LoadingOutlined />
                          </div>
                        ) : next ? (
                          <Image
                            src={next}
                            width={48}
                            height={48}
                            className="rounded-full object-cover ring-2 ring-sky-400/70"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full border border-dashed border-white/20 flex items-center justify-center text-slate-500">
                            <PictureOutlined />
                          </div>
                        )}
                        <span className="text-[10px] text-sky-300/80">Mới</span>
                      </div>
                      <div className="min-w-0 flex-1 ml-1">
                        <div className="text-[13px] text-slate-100 truncate">{p.name || `Fanpage ${p.id}`}</div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">{p.id}</div>
                      </div>
                      {source === 'ai' && !running && !s && aiStatus?.configured && (
                        <Tooltip title={aiImages[p.id] ? 'Tạo lại ảnh này' : 'Tạo ảnh cho trang này'}>
                          <Button
                            size="small"
                            type="text"
                            icon={aiImages[p.id] ? <ReloadOutlined /> : <RobotOutlined />}
                            loading={aiGenerating[p.id]}
                            onClick={() => {
                              aiCancelRef.current = false;
                              generateOne(p);
                            }}
                            className="text-slate-400 hover:!text-violet-300"
                          />
                        </Tooltip>
                      )}
                      {statusPill(s)}
                    </div>
                    {source === 'ai' && !s && aiErrors[p.id] && (
                      <div className="mt-2 rounded-lg bg-rose-500/10 text-rose-200 text-[11px] px-2.5 py-1.5 break-words">
                        {aiErrors[p.id]}
                      </div>
                    )}
                    {s?.status === 'ERROR' && s.error && (
                      <div className="mt-2 rounded-lg bg-rose-500/10 text-rose-200 text-[11px] px-2.5 py-1.5 break-words">
                        {s.error}
                      </div>
                    )}
                  </div>
                );
              })}
            </Image.PreviewGroup>
          </div>
        </section>
      </div>
    </Modal>
  );
};

export default ChangeAvatarModal;
