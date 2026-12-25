import React, { useState } from 'react';
import { App, Button, Checkbox, Input, Modal, Upload } from 'antd';
import { DownloadOutlined, FileProtectOutlined, UploadOutlined } from '@ant-design/icons';
import api from '../../config/axios';

const TEMPLATES_KEY = 'viplike_comment_templates_v1';
const MIN_PASSWORD = 8;

interface Preview {
  vias: { total: number; added: number };
  pages: { total: number };
  monitors: { total: number; added: number };
  hasSettings: boolean;
}

/** Comment templates live in this browser, not in the backend */
const readTemplates = (): any[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(TEMPLATES_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};
const errorText = (err: any, fallback: string) => err?.response?.data?.error || err?.message || fallback;

const BackupModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { message } = App.useApp();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = repeat.length > 0 && repeat !== password;
  const ready = password.length >= MIN_PASSWORD && repeat === password;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const res = await api.post('/system/backup', { password, commentTemplates: readTemplates() });
      const url = URL.createObjectURL(new Blob([JSON.stringify(res.data.file)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `viplike-sao-luu-${new Date().toLocaleDateString('sv-SE')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      message.success(`Đã tạo file sao lưu: ${res.data.vias} tài khoản, ${res.data.monitors} nguồn săn bài`);
      onClose();
    } catch (err) {
      message.error(errorText(err, 'Không tạo được file sao lưu'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title="Tạo file sao lưu" okText="Tải file" cancelText="Hủy" width={420} centered
      onCancel={() => !busy && onClose()} onOk={save} confirmLoading={busy} okButtonProps={{ disabled: !ready }}>
      <div className="space-y-4 pt-2">
        <label className="block text-[13px] text-slate-200">
          Mật khẩu cho file
          <Input.Password className="mt-1.5" autoFocus autoComplete="new-password" value={password}
            placeholder={`Ít nhất ${MIN_PASSWORD} ký tự`} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="block text-[13px] text-slate-200">
          Nhập lại mật khẩu
          <Input.Password className="mt-1.5" autoComplete="new-password" value={repeat} status={mismatch ? 'error' : ''}
            onChange={(e) => setRepeat(e.target.value)} onPressEnter={save} />
          {mismatch && <span className="mt-1 block text-xs text-rose-300" role="alert">Hai mật khẩu chưa giống nhau</span>}
        </label>
        <p className="m-0 rounded-xl bg-amber-400/10 px-3 py-2.5 text-[13px] text-amber-100">
          Quên mật khẩu là không mở lại được file. Hãy cất mật khẩu ở nơi khác với file.
        </p>
      </div>
    </Modal>
  );
};

const RestoreModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { message, modal } = App.useApp();
  const [file, setFile] = useState<{ name: string; content: any } | null>(null);
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [withSettings, setWithSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Files made before passwords existed are still accepted
  const locked = file?.content?.format === 'viplike-backup';

  const pick = async (picked: File) => {
    setPreview(null);
    setPassword('');
    setError('');
    setWithSettings(false);
    try {
      setFile({ name: picked.name, content: JSON.parse(await picked.text()) });
    } catch {
      setFile(null);
      setError('Không đọc được file này. Hãy chọn file sao lưu có đuôi .json');
    }
  };

  const run = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const body = { file: file.content, password };
      if (!preview) {
        const res = await api.post('/system/restore', { ...body, preview: true });
        setPreview(res.data);
        return;
      }
      const { data } = await api.post('/system/restore', { ...body, restoreSettings: withSettings });
      const mine = readTemplates();
      const names = new Set(mine.map((t) => t?.name));
      const extra = (data.commentTemplates || []).filter((t: any) => t?.name && !names.has(t.name));
      try {
        if (extra.length) localStorage.setItem(TEMPLATES_KEY, JSON.stringify([...mine, ...extra].slice(0, 30)));
      } catch {
        message.warning('Chưa lưu được mẫu bình luận');
      }
      onClose();
      // Reload, or the open settings form would still hold (and could save back) the old values
      modal.success({
        title: 'Đã khôi phục',
        content: `Thêm ${data.importedVias} tài khoản, ${data.importedMonitors} nguồn săn bài và cập nhật ${data.importedPages} Page.${
          data.importedMonitors ? ' Nguồn săn bài đang tạm dừng, bạn tự bật lại khi cần.' : ''
        }`,
        okText: 'Tải lại app',
        onOk: () => window.location.reload(),
      });
    } catch (err) {
      setError(errorText(err, 'Không khôi phục được'));
    } finally {
      setBusy(false);
    }
  };

  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-slate-300">{label}</span>
      <span className="tabular-nums text-slate-100">{value}</span>
    </div>
  );

  return (
    <Modal open title="Khôi phục từ file" okText={preview ? 'Khôi phục' : 'Xem nội dung'} cancelText="Hủy" width={420} centered
      onCancel={() => !busy && onClose()} onOk={run} confirmLoading={busy}
      okButtonProps={{ disabled: !file || (locked && !password) }}>
      <div className="space-y-4 pt-2">
        <Upload accept=".json,application/json" showUploadList={false} disabled={busy}
          beforeUpload={(f) => { pick(f); return false; }}>
          <Button icon={<UploadOutlined />} disabled={busy}>{file ? 'Chọn file khác' : 'Chọn file sao lưu'}</Button>
        </Upload>
        {file && <div className="truncate text-xs text-slate-400" title={file.name}>{file.name}</div>}
        {locked && !preview && (
          <label className="block text-[13px] text-slate-200">
            Mật khẩu của file
            <Input.Password className="mt-1.5" autoFocus autoComplete="off" value={password}
              onChange={(e) => setPassword(e.target.value)} onPressEnter={run} />
          </label>
        )}
        {preview && (
          <>
            <div className="rounded-xl bg-white/[0.06] px-4 py-2">
              {row('Tài khoản', `${preview.vias.total} · thêm mới ${preview.vias.added}`)}
              {row('Page', String(preview.pages.total))}
              {row('Nguồn săn bài', `${preview.monitors.total} · thêm mới ${preview.monitors.added}`)}
            </div>
            <p className="m-0 text-xs text-slate-400">Tài khoản đã có trên máy này được giữ nguyên, kể cả cookie.</p>
            {preview.hasSettings && (
              <Checkbox checked={withSettings} disabled={busy} onChange={(e) => setWithSettings(e.target.checked)}>
                <span className="text-[13px]">Thay cài đặt trên máy này, gồm cả bot Telegram</span>
              </Checkbox>
            )}
          </>
        )}
        {error && <div className="text-[13px] text-rose-300" role="alert">{error}</div>}
      </div>
    </Modal>
  );
};

/** Settings block: save everything to a password-protected file, or load it on another computer */
export const BackupSection: React.FC = () => {
  const [open, setOpen] = useState<'backup' | 'restore' | null>(null);
  return (
    <section className="app-surface flex flex-col justify-between gap-4 rounded-2xl px-5 py-5 sm:flex-row sm:items-center">
      <div>
        <h3 className="m-0 flex items-center gap-2 text-base font-semibold text-slate-100">
          <FileProtectOutlined /> Sao lưu
        </h3>
        <p className="m-0 mt-1 text-xs text-slate-400">
          Via, Page, nguồn săn bài và cài đặt, trong một file có mật khẩu. Không gồm lịch sử và kho ảnh.
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button icon={<UploadOutlined />} onClick={() => setOpen('restore')}>Khôi phục</Button>
        <Button type="primary" icon={<DownloadOutlined />} onClick={() => setOpen('backup')}>Tạo file</Button>
      </div>
      {open === 'backup' && <BackupModal onClose={() => setOpen(null)} />}
      {open === 'restore' && <RestoreModal onClose={() => setOpen(null)} />}
    </section>
  );
};
