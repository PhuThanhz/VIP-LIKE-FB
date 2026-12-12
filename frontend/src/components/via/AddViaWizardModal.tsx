import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Avatar,
  Button,
  Checkbox,
  Input,
  Modal,
  Progress,
  Segmented,
  Switch,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleFilled,
  ExclamationCircleFilled,
  FolderOpenOutlined,
  GlobalOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  RocketOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  UploadOutlined,
  UserOutlined,
} from '@ant-design/icons';
import api from '../../config/axios';
import { parseFacebookCookie, extractUidFromCookie } from '../../utils/cookieHelper';

export interface ScannedPageBrief {
  id: string;
  name: string;
  url: string;
}

export interface ExistingViaInfo {
  id: number;
  uid: string;
  pageName: string;
  proxyUrl?: string;
}

export interface AddViaWizardModalProps {
  open: boolean;
  existingVias: ExistingViaInfo[];
  onClose: () => void;
  onSuccess: () => void;
  onSavePagesForUid: (uid: string, pages: ScannedPageBrief[], viaName: string) => Promise<void>;
  onOpenDrawerForUid?: (uid: string) => void;
}

interface ParsedBulkRow {
  key: string;
  lineNo: number;
  uid: string;
  name: string;
  cookie: string;
  proxy: string;
  status: 'READY' | 'DUPLICATE' | 'INVALID';
  reason?: string;
  existingId?: number;
}

function extractUidFromLinkOrId(inputStr?: string): string {
  if (!inputStr) return '';
  const str = inputStr.trim();
  if (/^[0-9]{6,}$/.test(str)) return str;
  const idMatch = str.match(/(?:id=|\/profile\.php\?id=|\/user\/|\/)([0-9]{6,})/);
  if (idMatch) return idMatch[1];
  const vanityMatch = str.match(/facebook\.com\/([a-zA-Z0-9._-]+)/);
  if (vanityMatch && !['profile.php', 'groups', 'pages'].includes(vanityMatch[1])) {
    return vanityMatch[1];
  }
  return '';
}

function parseManualPagesText(text: string): ScannedPageBrief[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const results: ScannedPageBrief[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    let id = '';
    let name = '';
    let url = '';
    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      id = extractUidFromLinkOrId(parts[0]) || parts[0].replace(/[^0-9a-zA-Z._-]/g, '');
      name = parts[1] || '';
    } else if (line.includes('facebook.com')) {
      url = line;
      id = extractUidFromLinkOrId(line);
    } else {
      id = line.replace(/[^0-9a-zA-Z._-]/g, '');
    }
    if (id && !seen.has(id)) {
      seen.add(id);
      results.push({
        id,
        name: name || `Fanpage ${id}`,
        url: url || `https://www.facebook.com/${id}`,
      });
    }
  }
  return results;
}

const FORMAT_LABELS: Record<string, string> = {
  JSON_OBJECT_WITH_COOKIES: 'JSON Cookie-Editor',
  JSON_ARRAY: 'JSON Cookie Array',
  JSON_KV: 'JSON Key-Value',
  PIPE_DELIMITED: 'Chuỗi UID | PASS | 2FA | COOKIE',
  STANDARD_STRING: 'Chuỗi Cookie chuẩn',
};

export const AddViaWizardModal: React.FC<AddViaWizardModalProps> = ({
  open,
  existingVias,
  onClose,
  onSuccess,
  onSavePagesForUid,
  onOpenDrawerForUid,
}) => {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [cookieEntryType, setCookieEntryType] = useState<'paste' | 'fields'>('paste');
  const [rawCookie, setRawCookie] = useState('');
  const [cUserField, setCUserField] = useState('');
  const [xsField, setXsField] = useState('');
  const [viaName, setViaName] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [autoScanPages, setAutoScanPages] = useState(true);
  const [updateIfDuplicate, setUpdateIfDuplicate] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualPagesText, setManualPagesText] = useState('');

  // Live check states
  const [checkingLive, setCheckingLive] = useState(false);
  const [liveCheckResult, setLiveCheckResult] = useState<{
    checkedCookie: string;
    isLive: boolean;
    status: string;
    fbName?: string;
    error?: string;
  } | null>(null);
  const [testingProxy, setTestingProxy] = useState(false);
  const [proxyResult, setProxyResult] = useState<{
    success: boolean;
    ip?: string;
    country?: string;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  // Submission & Result state
  const [submitting, setSubmitting] = useState(false);
  const [stepStatus, setStepStatus] = useState('');
  const [doneResult, setDoneResult] = useState<{
    uid: string;
    name: string;
    updatedExisting: boolean;
    scannedPages: ScannedPageBrief[];
    scanError?: string;
  } | null>(null);

  // Bulk states
  const [bulkText, setBulkText] = useState('');
  const [bulkAutoScan, setBulkAutoScan] = useState(true);
  const [bulkUpdateDup, setBulkUpdateDup] = useState(true);
  const [bulkProgress, setBulkProgress] = useState<{
    phase: 'SAVE' | 'SCAN' | 'DONE';
    current: number;
    total: number;
    label: string;
    saved: number;
    updated: number;
    failed: number;
    totalPages: number;
  } | null>(null);

  const singleFileRef = useRef<HTMLInputElement | null>(null);
  const bulkFileRef = useRef<HTMLInputElement | null>(null);

  const existingMap = useMemo(() => {
    const m = new Map<string, ExistingViaInfo>();
    for (const v of existingVias) {
      if (v.uid) m.set(v.uid, v);
    }
    return m;
  }, [existingVias]);

  const effectiveCookieInput = useMemo(() => {
    if (cookieEntryType === 'fields') {
      const parts: string[] = [];
      if (cUserField.trim()) parts.push(`c_user=${cUserField.trim()}`);
      if (xsField.trim()) parts.push(`xs=${xsField.trim()}`);
      return parts.join('; ');
    }
    return rawCookie;
  }, [cookieEntryType, rawCookie, cUserField, xsField]);

  const parsedCookie = useMemo(() => parseFacebookCookie(effectiveCookieInput), [effectiveCookieInput]);
  const detectedUid = parsedCookie.c_user || extractUidFromCookie(effectiveCookieInput);
  const existingMatch = detectedUid ? existingMap.get(detectedUid) : undefined;
  const parsedManualPages = useMemo(() => parseManualPagesText(manualPagesText), [manualPagesText]);

  // Reset transient live check when cookie changes substantially
  useEffect(() => {
    if (liveCheckResult && liveCheckResult.checkedCookie !== (parsedCookie.cookieString || effectiveCookieInput.trim())) {
      setLiveCheckResult(null);
    }
  }, [parsedCookie.cookieString, effectiveCookieInput, liveCheckResult]);

  // Auto-extract proxy if user pasted UID|PASS|2FA|COOKIE|PROXY into single box
  useEffect(() => {
    if (cookieEntryType !== 'paste') return;
    const raw = rawCookie.trim();
    if (!raw.includes('|')) return;
    const parts = raw.split('|').map((p) => p.trim());
    const proxyCandidate = parts.find(
      (p) => !p.includes('c_user=') && !p.startsWith('{') && !p.startsWith('[') && p.includes(':') && (p.includes('.') || p.includes('http') || p.includes('socks'))
    );
    if (proxyCandidate && !proxyUrl) {
      setProxyUrl(proxyCandidate);
      setShowAdvanced(true);
    }
  }, [rawCookie, cookieEntryType, proxyUrl]);

  const resetForm = () => {
    setRawCookie('');
    setCUserField('');
    setXsField('');
    setViaName('');
    setProxyUrl('');
    setManualPagesText('');
    setLiveCheckResult(null);
    setProxyResult(null);
    setStepStatus('');
    setDoneResult(null);
    setBulkProgress(null);
  };

  const handleClose = () => {
    if (submitting) return;
    resetForm();
    onClose();
  };

  const handleCheckCookieLive = async () => {
    const cookieToCheck = parsedCookie.cookieString || effectiveCookieInput.trim();
    if (!parsedCookie.valid) {
      message.warning('Cookie cần có đủ cả c_user và xs trước khi kiểm tra!');
      return;
    }
    setCheckingLive(true);
    try {
      const res = await api.post('/buff-vias/health-check', {
        cookieString: cookieToCheck,
        proxyUrl: proxyUrl.trim(),
      });
      const first = res.data?.vias?.[0];
      if (first) {
        setLiveCheckResult({
          checkedCookie: cookieToCheck,
          isLive: Boolean(first.isLive),
          status: first.status || (first.isLive ? 'OK' : 'EXPIRED'),
          fbName: first.name || undefined,
          error: first.error || undefined,
        });
        if (first.isLive) {
          if (first.name && !viaName.trim()) {
            setViaName(first.name);
          }
          message.success(first.name ? `Cookie SỐNG! Tài khoản: ${first.name}` : 'Cookie còn SỐNG!');
        } else if (first.status !== 'EXPIRED' && first.status !== 'CHECKPOINT') {
          message.warning(`Chưa kiểm tra được Cookie (lỗi mạng hoặc proxy)${first.error ? `: ${first.error}` : ''}. Thử lại sau.`);
        } else {
          message.error(`Cookie ${first.status === 'CHECKPOINT' ? 'bị checkpoint' : 'hết hạn'}, lấy Cookie mới rồi dán lại`);
        }
      }
    } catch (e: any) {
      message.error(`Không kiểm tra được Cookie: ${e.response?.data?.error || e.message}`);
    } finally {
      setCheckingLive(false);
    }
  };

  const handleTestProxy = async () => {
    if (!proxyUrl.trim()) {
      message.warning('Nhập Proxy trước khi kiểm tra!');
      return;
    }
    setTestingProxy(true);
    setProxyResult(null);
    try {
      const res = await api.post('/proxy/test', { proxyUrl: proxyUrl.trim() });
      setProxyResult(res.data);
      if (res.data?.success) {
        message.success(`Proxy OK · ${res.data.latencyMs}ms (${res.data.ip})`);
      } else {
        message.error(res.data?.error || 'Proxy không kết nối được');
      }
    } catch (e: any) {
      const err = e.response?.data?.error || e.message;
      setProxyResult({ success: false, error: err });
      message.error(err);
    } finally {
      setTestingProxy(false);
    }
  };

  const handleSingleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setCookieEntryType('paste');
      setRawCookie(content.trim());
      const p = parseFacebookCookie(content.trim());
      if (p.valid) {
        message.success(`Đã đọc file "${file.name}" · UID ${p.c_user}`);
      } else {
        message.warning('Đã nạp file nhưng chưa nhận diện được đủ c_user & xs.');
      }
    } catch {
      message.error('Không đọc được nội dung file');
    }
  };

  const handleBulkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setBulkText((prev) => (prev.trim() ? `${prev.trim()}\n${content.trim()}` : content.trim()));
      message.success(`Đã nạp file "${file.name}" vào danh sách nhập hàng loạt`);
    } catch {
      message.error('Không đọc được file');
    }
  };

  const handleSubmitSingle = async () => {
    if (!parsedCookie.valid) {
      message.error('Cookie Facebook chưa hợp lệ (cần có đủ cả c_user và xs).');
      return;
    }
    const finalCookie = parsedCookie.cookieString || effectiveCookieInput.trim();
    const finalUid = detectedUid || `via_${Date.now()}`;
    const finalName =
      viaName.trim() ||
      liveCheckResult?.fbName ||
      existingMatch?.pageName ||
      `Via ${finalUid}`;
    const finalProxy = proxyUrl.trim();

    if (existingMatch && !updateIfDuplicate) {
      message.warning(`Via ${finalUid} đã tồn tại. Hãy bật "Cập nhật Cookie cho Via này" hoặc đổi Cookie khác.`);
      return;
    }

    setSubmitting(true);
    setDoneResult(null);

    try {
      const isUpdating = Boolean(existingMatch && updateIfDuplicate);
      setStepStatus(isUpdating ? 'Đang cập nhật Cookie cho Via...' : 'Đang lưu tài khoản Via vào hệ thống...');

      if (isUpdating && existingMatch) {
        await api.post('/vias/update-cookie', {
          uid: finalUid,
          cookieString: finalCookie,
          proxyUrl: finalProxy || undefined,
        });
        if (viaName.trim() && viaName.trim() !== existingMatch.pageName) {
          await api.put(`/connections/${existingMatch.id}`, { pageName: viaName.trim() }).catch(() => {});
        }
      } else {
        await api.post('/connections', {
          pageName: finalName,
          platformAccountId: finalUid,
          cookieString: finalCookie,
          proxyUrl: finalProxy,
          platform: 'FACEBOOK_PROFILE',
          accountType: 'PERSONAL_PROFILE_COOKIE',
        });
      }

      let collectedPages: ScannedPageBrief[] = [...parsedManualPages];
      let scanError: string | undefined;

      if (autoScanPages) {
        setStepStatus('Đang mở trình duyệt quét toàn bộ Fanpage của Via này (10–25s)...');
        try {
          const scanRes = await api.post('/buff-get-pages', {
            cookieString: finalCookie,
            forceRefresh: true,
            viaName: finalName,
            proxyUrl: finalProxy,
          });
          if (scanRes.data?.success && Array.isArray(scanRes.data.pages)) {
            const seen = new Set(collectedPages.map((p) => p.id));
            for (const p of scanRes.data.pages as ScannedPageBrief[]) {
              if (p.id && !seen.has(p.id)) {
                seen.add(p.id);
                collectedPages.push(p);
              }
            }
          }
        } catch (err: any) {
          scanError = err.response?.data?.error || err.message || 'Không quét được Fanpage tự động';
        }
      }

      if (collectedPages.length > 0) {
        setStepStatus(`Đang đồng bộ ${collectedPages.length} Fanpage vào Via...`);
        await onSavePagesForUid(finalUid, collectedPages, finalName);
      }

      onSuccess();
      setDoneResult({
        uid: finalUid,
        name: finalName,
        updatedExisting: isUpdating,
        scannedPages: collectedPages,
        scanError,
      });
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message || 'Lỗi khi lưu Via');
    } finally {
      setSubmitting(false);
      setStepStatus('');
    }
  };

  // Parse Bulk Lines for Preview Table
  const parsedBulkRows = useMemo<ParsedBulkRow[]>(() => {
    const raw = bulkText.trim();
    if (!raw) return [];

    // Whole JSON block case
    const whole = parseFacebookCookie(raw);
    if (whole.valid && whole.isJson) {
      const uid = whole.c_user;
      const exist = uid ? existingMap.get(uid) : undefined;
      return [
        {
          key: 'json_0',
          lineNo: 1,
          uid: uid || '—',
          name: exist?.pageName || (uid ? `Via ${uid}` : 'Via JSON'),
          cookie: whole.cookieString,
          proxy: '',
          status: exist ? 'DUPLICATE' : 'READY',
          reason: exist ? `Đã có (${exist.pageName})` : 'JSON hợp lệ',
          existingId: exist?.id,
        },
      ];
    }

    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    const seenUids = new Set<string>();

    return lines.map((line, idx) => {
      let uid = '';
      let name = '';
      let cookie = '';
      let proxy = '';

      const pDirect = parseFacebookCookie(line);
      if (pDirect.valid) {
        cookie = pDirect.cookieString;
        uid = pDirect.c_user;
        if (line.includes('|')) {
          const parts = line.split('|').map((p) => p.trim());
          const candidateName = parts[1] && !parts[1].includes('=') && !parts[1].includes('http') ? parts[1] : '';
          name = candidateName || `Via ${uid}`;
          const proxyCandidate = parts.find(
            (p) => !p.includes('c_user=') && !p.startsWith('{') && p.includes(':') && (p.includes('.') || p.includes('http') || p.includes('socks'))
          );
          if (proxyCandidate) proxy = proxyCandidate;
        } else {
          name = `Via ${uid}`;
        }
      } else if (line.includes('|')) {
        const parts = line.split('|').map((p) => p.trim());
        uid = extractUidFromLinkOrId(parts[0]) || parts[0];
        name = parts[1] || (uid ? `Via ${uid}` : '');
        const pSub = parseFacebookCookie(parts[2] || '');
        cookie = pSub.valid ? pSub.cookieString : '';
        proxy = parts[3] || '';
      }

      if (!cookie || !uid) {
        return {
          key: `row_${idx}`,
          lineNo: idx + 1,
          uid: uid || '—',
          name: name || '—',
          cookie: '',
          proxy,
          status: 'INVALID',
          reason: 'Thiếu c_user hoặc xs',
        };
      }

      if (seenUids.has(uid)) {
        return {
          key: `row_${idx}`,
          lineNo: idx + 1,
          uid,
          name: name || `Via ${uid}`,
          cookie,
          proxy,
          status: 'INVALID',
          reason: 'Trùng UID ngay trong danh sách dán',
        };
      }
      seenUids.add(uid);

      const exist = existingMap.get(uid);
      if (exist) {
        return {
          key: `row_${idx}`,
          lineNo: idx + 1,
          uid,
          name: name === `Via ${uid}` ? exist.pageName : name,
          cookie,
          proxy,
          status: 'DUPLICATE',
          reason: `Đã có (${exist.pageName})`,
          existingId: exist.id,
        };
      }

      return {
        key: `row_${idx}`,
        lineNo: idx + 1,
        uid,
        name: name || `Via ${uid}`,
        cookie,
        proxy,
        status: 'READY',
      };
    });
  }, [bulkText, existingMap]);

  const actionableBulkRows = useMemo(
    () =>
      parsedBulkRows.filter(
        (r) => r.status === 'READY' || (r.status === 'DUPLICATE' && bulkUpdateDup)
      ),
    [parsedBulkRows, bulkUpdateDup]
  );

  const handleSubmitBulk = async () => {
    if (actionableBulkRows.length === 0) {
      message.warning('Không có dòng Via hợp lệ nào để nhập!');
      return;
    }

    setSubmitting(true);
    let saved = 0;
    let updated = 0;
    let failed = 0;
    let totalPages = 0;
    const savedForScan: ParsedBulkRow[] = [];

    for (let i = 0; i < actionableBulkRows.length; i++) {
      const row = actionableBulkRows[i];
      setBulkProgress({
        phase: 'SAVE',
        current: i + 1,
        total: actionableBulkRows.length,
        label: `Đang lưu Via ${row.uid} (${i + 1}/${actionableBulkRows.length})...`,
        saved,
        updated,
        failed,
        totalPages,
      });

      try {
        if (row.status === 'DUPLICATE') {
          await api.post('/vias/update-cookie', {
            uid: row.uid,
            cookieString: row.cookie,
            proxyUrl: row.proxy || undefined,
          });
          updated++;
        } else {
          await api.post('/connections', {
            pageName: row.name,
            platformAccountId: row.uid,
            cookieString: row.cookie,
            proxyUrl: row.proxy,
            platform: 'FACEBOOK_PROFILE',
            accountType: 'PERSONAL_PROFILE_COOKIE',
          });
          saved++;
        }
        savedForScan.push(row);
      } catch {
        failed++;
      }
    }

    if (bulkAutoScan && savedForScan.length > 0) {
      for (let i = 0; i < savedForScan.length; i++) {
        const row = savedForScan[i];
        setBulkProgress({
          phase: 'SCAN',
          current: i + 1,
          total: savedForScan.length,
          label: `Đang quét Fanpage cho ${row.name} (${i + 1}/${savedForScan.length})...`,
          saved,
          updated,
          failed,
          totalPages,
        });
        try {
          const scanRes = await api.post('/buff-get-pages', {
            cookieString: row.cookie,
            forceRefresh: true,
            viaName: row.name,
            proxyUrl: row.proxy,
          });
          if (scanRes.data?.success && Array.isArray(scanRes.data.pages) && scanRes.data.pages.length > 0) {
            await onSavePagesForUid(row.uid, scanRes.data.pages, row.name);
            totalPages += scanRes.data.pages.length;
          }
        } catch {
          // Continue scanning next Via even if one fails
        }
      }
    }

    setBulkProgress({
      phase: 'DONE',
      current: actionableBulkRows.length,
      total: actionableBulkRows.length,
      label: 'Hoàn tất nhập hàng loạt!',
      saved,
      updated,
      failed,
      totalPages,
    });
    setSubmitting(false);
    onSuccess();
    message.success(`Hoàn tất: +${saved} mới, ${updated} cập nhật, quét được ${totalPages} Fanpage!`);
  };

  const bulkColumns: ColumnsType<ParsedBulkRow> = [
    { title: '#', dataIndex: 'lineNo', width: 42, render: (v) => <span className="text-slate-500 font-mono text-[11px]">{v}</span> },
    { title: 'UID', dataIndex: 'uid', width: 145, render: (v) => <span className="font-mono text-xs text-slate-200">{v}</span> },
    { title: 'Tên gợi nhớ', dataIndex: 'name', ellipsis: true, render: (v) => <span className="text-xs text-slate-300">{v}</span> },
    {
      title: 'Proxy',
      dataIndex: 'proxy',
      width: 130,
      ellipsis: true,
      render: (v) => (v ? <span className="font-mono text-[11px] text-slate-400">{v}</span> : <span className="text-[11px] text-slate-600">IP máy</span>),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 170,
      render: (st: ParsedBulkRow['status'], r) => {
        if (st === 'READY') return <Tag color="success" className="!m-0 text-[11px]">Sẵn sàng thêm</Tag>;
        if (st === 'DUPLICATE') {
          return (
            <Tooltip title={r.reason}>
              <Tag color="warning" className="!m-0 text-[11px]">
                {bulkUpdateDup ? 'Sẽ cập nhật Cookie' : 'Đã có (bỏ qua)'}
              </Tag>
            </Tooltip>
          );
        }
        return (
          <Tooltip title={r.reason}>
            <Tag color="error" className="!m-0 text-[11px]">{r.reason || 'Lỗi'}</Tag>
          </Tooltip>
        );
      },
    },
  ];

  return (
    <Modal
      open={open}
      onCancel={handleClose}
      footer={null}
      width={820}
      centered
      maskClosable={!submitting}
      destroyOnClose={false}
      className="dark-modal"
      title={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-7 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <PlusOutlined />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-100 leading-tight">Thêm Via &amp; Quét Fanpage</div>
              <div className="text-[11px] font-normal text-slate-400">
                Dán Cookie → Tự nhận diện nick → Tự lấy toàn bộ Fanpage
              </div>
            </div>
          </div>
          {!doneResult && (
            <Segmented
              size="small"
              disabled={submitting}
              value={mode}
              onChange={(v) => setMode(v as 'single' | 'bulk')}
              options={[
                { label: 'Thêm 1 Via', value: 'single' },
                { label: 'Nhập hàng loạt', value: 'bulk' },
              ]}
            />
          )}
        </div>
      }
    >
      <div className="pt-3 space-y-4">
        {mode === 'single' ? (
          doneResult ? (
            /* RESULT STEP AFTER SAVING & SCANNING */
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    size={48}
                    src={/^[0-9]+$/.test(doneResult.uid) ? `https://graph.facebook.com/${doneResult.uid}/picture?type=normal` : undefined}
                    icon={<UserOutlined />}
                    className="shrink-0 bg-slate-800 border border-emerald-500/40"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircleFilled className="text-emerald-400" />
                      <span className="text-sm font-semibold text-slate-100 truncate">{doneResult.name}</span>
                      <Tag color="success" className="!m-0 text-[10px]">
                        {doneResult.updatedExisting ? 'Đã cập nhật Cookie' : 'Đã thêm mới'}
                      </Tag>
                    </div>
                    <div className="text-xs text-slate-400 font-mono mt-0.5">UID: {doneResult.uid}</div>
                  </div>
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <div className="text-xs text-slate-400">Fanpage sẵn sàng</div>
                  <div className="text-xl font-bold text-cyan-300 tabular-nums">{doneResult.scannedPages.length} Page</div>
                </div>
              </div>

              {doneResult.scanError && (
                <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2">
                  <span>Via đã lưu, nhưng quét tự động chưa lấy được Page ({doneResult.scanError}). Bạn có thể mở quản lý Page để dán tay hoặc quét lại.</span>
                </div>
              )}

              {doneResult.scannedPages.length > 0 ? (
                <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-slate-300">
                    Danh sách Fanpage đã nạp cho Via này ({doneResult.scannedPages.length}):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {doneResult.scannedPages.slice(0, 16).map((p) => (
                      <div key={p.id} className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-950/70 border border-slate-800/80 min-w-0">
                        <Avatar
                          size={28}
                          src={/^[0-9]+$/.test(p.id) ? `https://graph.facebook.com/${p.id}/picture?type=normal` : undefined}
                          icon={<ThunderboltOutlined />}
                          className="shrink-0 bg-cyan-950 text-cyan-400"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-200 truncate">{p.name}</div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">{p.id}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {doneResult.scannedPages.length > 16 && (
                    <div className="text-[11px] text-slate-400 text-center">
                      ...và {doneResult.scannedPages.length - 16} Fanpage khác.
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 text-center text-xs text-slate-400">
                  Chưa có Fanpage nào được gắn. Bạn có thể bấm <b>Quản lý Fanpage</b> để quét lại hoặc dán danh sách ID Page.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => resetForm()}
                >
                  Thêm Via khác
                </Button>
                <div className="flex items-center gap-2">
                  {onOpenDrawerForUid && (
                    <Button
                      onClick={() => {
                        const targetUid = doneResult.uid;
                        handleClose();
                        onOpenDrawerForUid(targetUid);
                      }}
                    >
                      Quản lý / Thêm Page tay
                    </Button>
                  )}
                  <Button type="primary" onClick={handleClose}>
                    Hoàn tất
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            /* SINGLE VIA STEP-BY-STEP FORM */
            <div className="space-y-4">
              {/* Step 1: Cookie Input */}
              <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 text-xs font-bold flex items-center justify-center">1</span>
                    <span className="text-xs font-semibold text-slate-100">Dán Cookie Facebook (bắt buộc)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={singleFileRef}
                      type="file"
                      accept=".txt,.json,application/json,text/plain"
                      className="hidden"
                      onChange={handleSingleFileUpload}
                    />
                    <Button
                      size="small"
                      icon={<FolderOpenOutlined />}
                      onClick={() => singleFileRef.current?.click()}
                      disabled={submitting}
                    >
                      Chọn file
                    </Button>
                    <Button
                      size="small"
                      type="text"
                      icon={<QuestionCircleOutlined />}
                      onClick={() => setShowGuide((v) => !v)}
                      className="text-sky-400 hover:text-sky-300"
                    >
                      Cách lấy Cookie
                    </Button>
                    <Segmented
                      size="small"
                      value={cookieEntryType}
                      onChange={(v) => setCookieEntryType(v as 'paste' | 'fields')}
                      options={[
                        { label: 'Dán nhanh', value: 'paste' },
                        { label: 'c_user + xs', value: 'fields' },
                      ]}
                    />
                  </div>
                </div>

                {showGuide && (
                  <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-500/30 text-xs text-slate-300 space-y-1">
                    <div className="font-semibold text-sky-300">Cách lấy Cookie nhanh trong 30 giây:</div>
                    <div>1. Cài tiện ích <b>Cookie-Editor</b> (hoặc J2TEAM Cookies) trên Chrome đang đăng nhập Facebook.</div>
                    <div>2. Mở facebook.com → bấm biểu tượng tiện ích → chọn <b>Export → Export as JSON</b> (hoặc Copy).</div>
                    <div>3. Dán thẳng vào ô bên dưới — hệ thống tự đọc UID, tên và tất cả thông số cần thiết.</div>
                  </div>
                )}

                {cookieEntryType === 'paste' ? (
                  <Input.TextArea
                    rows={3}
                    disabled={submitting}
                    value={rawCookie}
                    onChange={(e) => setRawCookie(e.target.value)}
                    placeholder="Dán Cookie vào đây... (hỗ trợ JSON Cookie-Editor, c_user=...; xs=..., hoặc UID|PASS|2FA|COOKIE)"
                    className="font-mono text-xs bg-slate-950 border-slate-700 text-slate-100 rounded-xl"
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 font-mono mb-1">c_user (UID số) *</label>
                      <Input
                        disabled={submitting}
                        value={cUserField}
                        onChange={(e) => setCUserField(e.target.value)}
                        placeholder="100023403136194"
                        className="font-mono text-xs h-9"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 font-mono mb-1">xs (Session token) *</label>
                      <Input
                        disabled={submitting}
                        value={xsField}
                        onChange={(e) => setXsField(e.target.value)}
                        placeholder="2%3A0UeZEJylLU5ccA%3A2..."
                        className="font-mono text-xs h-9"
                      />
                    </div>
                  </div>
                )}

                {/* Instant Recognition Card */}
                {effectiveCookieInput.trim() && (
                  <div
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      parsedCookie.valid
                        ? liveCheckResult && !liveCheckResult.isLive
                          ? 'bg-rose-950/30 border-rose-500/40'
                          : 'bg-emerald-950/25 border-emerald-500/35'
                        : 'bg-amber-950/25 border-amber-500/35'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        size={40}
                        src={/^[0-9]+$/.test(detectedUid) ? `https://graph.facebook.com/${detectedUid}/picture?type=normal` : undefined}
                        icon={<UserOutlined />}
                        className="shrink-0 bg-slate-800"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {parsedCookie.valid ? (
                            <CheckCircleFilled className="text-emerald-400 shrink-0" />
                          ) : (
                            <ExclamationCircleFilled className="text-amber-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {liveCheckResult?.fbName || viaName.trim() || (detectedUid ? `UID ${detectedUid}` : 'Chưa nhận diện được UID')}
                          </span>
                          {parsedCookie.sourceFormat !== 'UNKNOWN' && (
                            <Tag className="!m-0 text-[10px]">
                              {FORMAT_LABELS[parsedCookie.sourceFormat] || parsedCookie.sourceFormat}
                            </Tag>
                          )}
                          {liveCheckResult && (
                            <Tag
                              color={
                                liveCheckResult.isLive
                                  ? 'success'
                                  : liveCheckResult.status === 'EXPIRED' || liveCheckResult.status === 'CHECKPOINT'
                                  ? 'error'
                                  : 'default'
                              }
                              className="!m-0 text-[10px]"
                            >
                              {liveCheckResult.isLive
                                ? 'Cookie SỐNG'
                                : liveCheckResult.status === 'CHECKPOINT'
                                ? 'Checkpoint'
                                : liveCheckResult.status === 'EXPIRED'
                                ? 'Hết hạn'
                                : 'Chưa kiểm tra được'}
                            </Tag>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {parsedCookie.valid ? (
                            <span>
                              Đủ <code>c_user</code> + <code>xs</code>
                              {parsedCookie.cookieCount > 0 ? ` (${parsedCookie.cookieCount} cookie)` : ''}
                            </span>
                          ) : (
                            <span className="text-amber-300">
                              Thiếu {!parsedCookie.c_user ? 'c_user' : ''} {!parsedCookie.c_user && !parsedCookie.xs ? 'và' : ''} {!parsedCookie.xs ? 'xs' : ''} — vui lòng kiểm tra lại chuỗi Cookie
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <Button
                      size="small"
                      icon={<SafetyCertificateOutlined className="text-emerald-400" />}
                      loading={checkingLive}
                      disabled={!parsedCookie.valid || submitting}
                      onClick={handleCheckCookieLive}
                      className="shrink-0"
                    >
                      Kiểm tra sống &amp; lấy tên
                    </Button>
                  </div>
                )}

                {existingMatch && (
                  <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-amber-200">
                      Via <b>{existingMatch.pageName}</b> (<code className="font-mono">{existingMatch.uid}</code>) đã có sẵn trong hệ thống.
                    </span>
                    <Checkbox
                      checked={updateIfDuplicate}
                      onChange={(e) => setUpdateIfDuplicate(e.target.checked)}
                      className="text-amber-200 text-xs"
                    >
                      Cập nhật Cookie mới cho Via này
                    </Checkbox>
                  </div>
                )}
              </div>

              {/* Step 2: Optional Name, Proxy & Manual Pages */}
              <div className="p-4 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-700/60 text-slate-300 text-xs font-bold flex items-center justify-center">2</span>
                    <span className="text-xs font-semibold text-slate-200">Tên gọi &amp; Proxy <span className="text-slate-500 font-normal">(không bắt buộc)</span></span>
                  </div>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="p-0 h-auto text-xs"
                  >
                    {showAdvanced ? 'Ẩn dán Page tay' : '+ Dán sẵn Page tay'}
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Tên gợi nhớ</label>
                    <Input
                      disabled={submitting}
                      value={viaName}
                      onChange={(e) => setViaName(e.target.value)}
                      placeholder={liveCheckResult?.fbName || (detectedUid ? `Mặc định: Via ${detectedUid}` : 'VD: Via Bán Hàng 01')}
                      className="text-xs h-9"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-slate-400">Proxy riêng</label>
                      <Button
                        size="small"
                        type="link"
                        loading={testingProxy}
                        onClick={handleTestProxy}
                        disabled={!proxyUrl.trim() || submitting}
                        className="p-0 h-auto text-[11px]"
                      >
                        Test Proxy
                      </Button>
                    </div>
                    <Input
                      disabled={submitting}
                      value={proxyUrl}
                      onChange={(e) => setProxyUrl(e.target.value)}
                      prefix={<GlobalOutlined className="text-slate-500" />}
                      placeholder="Để trống để dùng IP máy · ip:port:user:pass"
                      className="font-mono text-xs h-9"
                    />
                    {proxyResult && (
                      <div className={`mt-1 text-[11px] ${proxyResult.success ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {proxyResult.success
                          ? `Proxy sống · ${proxyResult.latencyMs}ms (${proxyResult.ip})`
                          : `Lỗi: ${proxyResult.error}`}
                      </div>
                    )}
                  </div>
                </div>

                {showAdvanced && (
                  <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Dán sẵn danh sách ID / Link Fanpage (mỗi dòng 1 Page, định dạng <code className="text-cyan-300">ID | Tên Page</code>):</span>
                      <span className="text-cyan-300 font-semibold">{parsedManualPages.length} Page</span>
                    </div>
                    <Input.TextArea
                      rows={3}
                      disabled={submitting}
                      value={manualPagesText}
                      onChange={(e) => setManualPagesText(e.target.value)}
                      placeholder={`61586984840264 | Fanpage A\nhttps://www.facebook.com/10008765432198`}
                      className="font-mono text-xs bg-slate-950 border-slate-700 text-slate-100 rounded-xl"
                    />
                  </div>
                )}
              </div>

              {/* Step 3: Auto-scan switch + Action */}
              <div className="p-3.5 rounded-2xl bg-cyan-950/20 border border-cyan-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <Switch size="small" checked={autoScanPages} onChange={setAutoScanPages} disabled={submitting} />
                  <div>
                    <div className="text-xs font-medium text-slate-100">Tự động quét toàn bộ Fanpage ngay sau khi thêm Via</div>
                    <div className="text-[11px] text-slate-400">Mở trình duyệt ẩn lấy hết Page mà Via này đang cầm (khuyên bật)</div>
                  </div>
                </label>

                <Button
                  type="primary"
                  size="large"
                  icon={<RocketOutlined />}
                  loading={submitting}
                  disabled={!parsedCookie.valid}
                  onClick={handleSubmitSingle}
                  className="font-semibold shrink-0"
                >
                  {submitting
                    ? 'Đang xử lý...'
                    : autoScanPages
                    ? existingMatch && updateIfDuplicate
                      ? 'Cập nhật & Quét Page'
                      : 'Thêm Via & Quét Page'
                    : existingMatch && updateIfDuplicate
                    ? 'Cập nhật Via'
                    : 'Lưu Via'}
                </Button>
              </div>

              {submitting && stepStatus && (
                <div className="p-3 rounded-xl bg-slate-900 border border-cyan-500/30 text-xs text-cyan-300 flex items-center gap-2">
                  <ReloadOutlined spin />
                  <span>{stepStatus}</span>
                </div>
              )}
            </div>
          )
        ) : (
          /* BULK IMPORT TAB WITH PREVIEW TABLE */
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-300">
                Dán danh sách Via (mỗi dòng 1 nick) hoặc tải file <code>.txt</code> / <code>.json</code>:
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={bulkFileRef}
                  type="file"
                  accept=".txt,.csv,.json"
                  className="hidden"
                  onChange={handleBulkFileUpload}
                />
                <Button size="small" icon={<FolderOpenOutlined />} onClick={() => bulkFileRef.current?.click()} disabled={submitting}>
                  Tải file danh sách
                </Button>
                {bulkText && (
                  <Button size="small" type="text" onClick={() => { setBulkText(''); setBulkProgress(null); }} disabled={submitting}>
                    Xóa trắng
                  </Button>
                )}
              </div>
            </div>

            <div className="text-[11px] font-mono text-slate-400 bg-slate-950/80 px-3 py-2 rounded-xl border border-slate-800 space-y-0.5">
              <div>• <code>UID | Mật khẩu | 2FA | Cookie | Proxy</code> (nick mua về)</div>
              <div>• <code>UID/Link | Tên Via | Cookie | Proxy</code> hoặc chỉ chuỗi <code>c_user=...; xs=...</code></div>
            </div>

            <Input.TextArea
              rows={5}
              disabled={submitting}
              value={bulkText}
              onChange={(e) => {
                setBulkText(e.target.value);
                if (bulkProgress?.phase === 'DONE') setBulkProgress(null);
              }}
              placeholder={`100089876543210 | ThanhAn | c_user=100089876543210; xs=... | http://user:pass@1.2.3.4:8080\n100098765432100 | pass | 2fa | c_user=100098765432100; xs=...`}
              className="font-mono text-xs bg-slate-950 border-slate-700 text-slate-100 rounded-xl"
            />

            {parsedBulkRows.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-slate-300 font-semibold">Xem trước ({parsedBulkRows.length} dòng):</span>
                    <Tag color="success" className="!m-0 text-[11px]">
                      {parsedBulkRows.filter((r) => r.status === 'READY').length} mới
                    </Tag>
                    {parsedBulkRows.some((r) => r.status === 'DUPLICATE') && (
                      <Tag color="warning" className="!m-0 text-[11px]">
                        {parsedBulkRows.filter((r) => r.status === 'DUPLICATE').length} đã có
                      </Tag>
                    )}
                    {parsedBulkRows.some((r) => r.status === 'INVALID') && (
                      <Tag color="error" className="!m-0 text-[11px]">
                        {parsedBulkRows.filter((r) => r.status === 'INVALID').length} lỗi
                      </Tag>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <Checkbox checked={bulkUpdateDup} onChange={(e) => setBulkUpdateDup(e.target.checked)} disabled={submitting} className="text-xs text-slate-300">
                      Cập nhật nếu trùng
                    </Checkbox>
                    <Checkbox checked={bulkAutoScan} onChange={(e) => setBulkAutoScan(e.target.checked)} disabled={submitting} className="text-xs text-slate-300">
                      Quét Page tự động
                    </Checkbox>
                  </div>
                </div>

                <Table
                  size="small"
                  dataSource={parsedBulkRows}
                  columns={bulkColumns}
                  pagination={parsedBulkRows.length > 5 ? { pageSize: 5, size: 'small' } : false}
                  scroll={{ y: 200 }}
                  className="border border-slate-800 rounded-xl overflow-hidden"
                />
              </div>
            )}

            {bulkProgress && (
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className={bulkProgress.phase === 'DONE' ? 'text-emerald-400 font-semibold' : 'text-cyan-300'}>
                    {bulkProgress.label}
                  </span>
                  <span className="font-mono text-slate-400">
                    {bulkProgress.current}/{bulkProgress.total}
                  </span>
                </div>
                <Progress
                  percent={bulkProgress.total > 0 ? Math.round((bulkProgress.current / bulkProgress.total) * 100) : 100}
                  status={bulkProgress.phase === 'DONE' ? 'success' : 'active'}
                  size="small"
                />
                {bulkProgress.phase === 'DONE' && (
                  <div className="text-[11px] text-slate-400 flex flex-wrap gap-3">
                    <span className="text-emerald-400">+{bulkProgress.saved} Via mới</span>
                    <span className="text-amber-300">{bulkProgress.updated} Via cập nhật</span>
                    {bulkProgress.failed > 0 && <span className="text-rose-400">{bulkProgress.failed} lỗi</span>}
                    <span className="text-cyan-300">{bulkProgress.totalPages} Fanpage đã quét</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <Button onClick={handleClose} disabled={submitting}>
                {bulkProgress?.phase === 'DONE' ? 'Đóng' : 'Hủy'}
              </Button>
              <Button
                type="primary"
                icon={<UploadOutlined />}
                loading={submitting}
                disabled={actionableBulkRows.length === 0}
                onClick={handleSubmitBulk}
                className="font-semibold"
              >
                {bulkAutoScan
                  ? `Nhập ${actionableBulkRows.length} Via & Quét Page`
                  : `Nhập ${actionableBulkRows.length} Via`}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default AddViaWizardModal;
