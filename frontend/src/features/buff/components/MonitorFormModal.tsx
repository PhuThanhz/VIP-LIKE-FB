import React, { useState, useEffect, useMemo } from 'react';
import { Modal, Button, Input, Select, InputNumber, Switch, Segmented, App } from 'antd';
import { CaretRightOutlined } from '@ant-design/icons';
import axios from 'axios';
import type { BuffMonitor } from '../types';
import { SEEDING_NICHE_PRESETS } from '../constants';
import { resolveSpintax } from '../utils';

export interface MonitorFormModalProps {
  open: boolean;
  editing?: BuffMonitor | null;
  prefillUrl?: string;
  maxPagesPerPost: number;
  workerBaseUrl: string;
  onClose: () => void;
  onSaved: () => void;
}

export default function MonitorFormModal({
  open,
  editing,
  prefillUrl,
  maxPagesPerPost,
  workerBaseUrl,
  onClose,
  onSaved,
}: MonitorFormModalProps) {
  const { message } = App.useApp();

  const [editingMonitorId, setEditingMonitorId] = useState<string | null>(null);
  const [loadingMonitors, setLoadingMonitors] = useState<boolean>(false);

  // Monitor Form state
  const [monInputMode, setMonInputMode] = useState<'single' | 'bulk'>('single');
  const [monBulkUrlsText, setMonBulkUrlsText] = useState<string>('');
  const [monTargetUrl, setMonTargetUrl] = useState<string>('');
  const [monTargetName, setMonTargetName] = useState<string>('');
  const [monCustomerTag, setMonCustomerTag] = useState<string>('');
  const [monTargetType, setMonTargetType] = useState<'PAGE' | 'GROUP' | 'PROFILE'>('PAGE');
  const [monInterval, setMonInterval] = useState<number>(10);
  const [monTargetLikes, setMonTargetLikes] = useState<number | 'ALL'>('ALL');
  const [monReaction, setMonReaction] = useState<string>('RANDOM_POSITIVE');
  const [monEnableComment, setMonEnableComment] = useState<boolean>(false);
  const [monCommentText, setMonCommentText] = useState<string>(
    '{Sản phẩm|Mẫu này} đẹp quá shop ơi! {Tư vấn|Inbox} em nhé! ❤️\n' +
    'Đẹp xuất sắc luôn ạ! Chúc shop {bão đơn|buôn may bán đắt} nha! 🌟\n' +
    'Chất lượng tuyệt vời, giá cả hợp lý! Đã ủng hộ shop nhiều lần 👍'
  );
  const [monDelayMinutes, setMonDelayMinutes] = useState<number>(3);
  const [monViaMode, setMonViaMode] = useState<string>('ALL_VIAS');
  const [monMaxPostsPerDay, setMonMaxPostsPerDay] = useState<number>(5);
  const [monVariancePercent, setMonVariancePercent] = useState<number>(10);
  const [monEnableDripFeed, setMonEnableDripFeed] = useState<boolean>(false);
  const [monDripDurationMinutes, setMonDripDurationMinutes] = useState<number>(20);
  const [monExpiryDays, setMonExpiryDays] = useState<number>(30);
  const [spintaxSampleOutputs, setSpintaxSampleOutputs] = useState<string[]>([]);
  const [monShowAdvanced, setMonShowAdvanced] = useState<boolean>(false);
  const [monMaxExistingReactions, setMonMaxExistingReactions] = useState<number>(0);
  const [monSmartTarget, setMonSmartTarget] = useState<boolean>(false);
  const [monIncludeKeywords, setMonIncludeKeywords] = useState<string>('');
  const [monExcludeKeywords, setMonExcludeKeywords] = useState<string>('');
  const [savedCommentTemplates, setSavedCommentTemplates] = useState<Array<{ id: string; name: string; lines: string[] }>>([]);

  useEffect(() => {
    if (!open) return;
    try {
      const raw = localStorage.getItem('viplike_comment_templates_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedCommentTemplates(parsed);
      }
    } catch {}
    if (editing) {
      setEditingMonitorId(editing.id);
      setMonTargetUrl(editing.targetUrl);
      setMonTargetName(editing.targetName);
      setMonCustomerTag(editing.customerTag || '');
      setMonTargetType(editing.targetType || 'PAGE');
      setMonInterval(editing.checkIntervalMinutes || 10);
      setMonTargetLikes(editing.buffConfig?.targetLikes ?? 'ALL');
      setMonReaction(editing.buffConfig?.reactionType || 'RANDOM_POSITIVE');
      setMonEnableComment(Boolean(editing.buffConfig?.enableComment));
      setMonCommentText(
        Array.isArray(editing.buffConfig?.comments) && editing.buffConfig.comments.length > 0
          ? editing.buffConfig.comments.join('\n')
          : '{Sản phẩm|Mẫu này} đẹp quá shop ơi! {Tư vấn|Inbox} em nhé! ❤️\nĐẹp xuất sắc luôn ạ! 🌟'
      );
      setMonDelayMinutes(editing.buffConfig?.delayMinutes ?? 3);
      setMonViaMode(editing.buffConfig?.viaMode || 'ALL_VIAS');
      setMonMaxPostsPerDay(editing.buffConfig?.maxPostsPerDay ?? 5);
      setMonVariancePercent(editing.buffConfig?.variancePercent ?? 10);
      setMonEnableDripFeed(Boolean(editing.buffConfig?.enableDripFeed));
      setMonDripDurationMinutes(editing.buffConfig?.dripDurationMinutes || 20);
      setMonMaxExistingReactions(Number(editing.buffConfig?.maxExistingReactions) || 0);
      setMonSmartTarget(Boolean(editing.buffConfig?.smartTarget));
      setMonIncludeKeywords(
        Array.isArray(editing.buffConfig?.includeKeywords)
          ? editing.buffConfig.includeKeywords.join(', ')
          : String((editing.buffConfig as any)?.includeKeywords || '')
      );
      setMonExcludeKeywords(
        Array.isArray(editing.buffConfig?.excludeKeywords)
          ? editing.buffConfig.excludeKeywords.join(', ')
          : String((editing.buffConfig as any)?.excludeKeywords || '')
      );
      const remainingDays = (editing as any).expiresAt
        ? Math.max(1, Math.round((new Date((editing as any).expiresAt).getTime() - Date.now()) / (24 * 3600 * 1000)))
        : 30;
      setMonExpiryDays(remainingDays);
    } else {
      setEditingMonitorId(null);
      setMonInputMode('single');
      setMonBulkUrlsText('');
      setMonTargetUrl(prefillUrl || '');
      setMonTargetName('');
      setMonCustomerTag('');
      setMonTargetType('PAGE');
      setMonInterval(10);
      setMonTargetLikes(100);
      setMonReaction('RANDOM_POSITIVE');
      setMonEnableComment(false);
      setMonDelayMinutes(3);
      setMonViaMode('ALL_VIAS');
      setMonMaxPostsPerDay(5);
      setMonVariancePercent(10);
      setMonEnableDripFeed(false);
      setMonDripDurationMinutes(20);
      setMonMaxExistingReactions(0);
      setMonSmartTarget(false);
      setMonIncludeKeywords('');
      setMonExcludeKeywords('');
      setMonExpiryDays(30);
    }
    setSpintaxSampleOutputs([]);
  }, [open, editing, prefillUrl]);

  const bulkLineCount = useMemo(
    () => monBulkUrlsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length,
    [monBulkUrlsText]
  );

  const handleSaveMonitor = async () => {
    const isBulk = !editingMonitorId && monInputMode === 'bulk';
    if (isBulk) {
      if (bulkLineCount === 0) {
        message.warning('Vui lòng dán ít nhất 1 link Fanpage / Group cần theo dõi!');
        return;
      }
    } else if (!monTargetUrl.trim()) {
      message.warning('Vui lòng nhập link Fanpage / Group / Profile cần theo dõi!');
      return;
    }

    setLoadingMonitors(true);
    try {
      const commentsList = monCommentText.split('\n').map((s) => s.trim()).filter(Boolean);
      const expiresAt = monExpiryDays > 0 ? new Date(Date.now() + monExpiryDays * 24 * 3600 * 1000).toISOString() : null;
      const buffConfig = {
        targetLikes: monTargetLikes,
        variancePercent: monVariancePercent,
        maxPostsPerDay: monMaxPostsPerDay,
        maxExistingReactions: monMaxExistingReactions || 0,
        smartTarget: monSmartTarget,
        includeKeywords: monIncludeKeywords.split(/[,\r\n;]+/).map((s) => s.trim()).filter(Boolean),
        excludeKeywords: monExcludeKeywords.split(/[,\r\n;]+/).map((s) => s.trim()).filter(Boolean),
        enableDripFeed: monEnableDripFeed,
        dripDurationMinutes: monDripDurationMinutes,
        reactionType: monReaction,
        enableLike: true,
        enableComment: monEnableComment,
        comments: commentsList,
        delayMinutes: monDelayMinutes,
        viaMode: monViaMode,
      };

      if (isBulk) {
        const res = await axios.post(`${workerBaseUrl}/api/buff-monitors/batch`, {
          urlsText: monBulkUrlsText,
          customerTag: monCustomerTag.trim(),
          targetType: monTargetType,
          checkIntervalMinutes: monInterval,
          expiresAt,
          buffConfig,
        });
        if (res.data?.success) {
          const created = Number(res.data.createdCount || 0);
          const dupes = Number(res.data.skippedDuplicateCount || 0);
          const invalid = Number(res.data.invalidCount || 0);
          const extras = [
            dupes > 0 ? `bỏ qua ${dupes} link trùng` : '',
            invalid > 0 ? `${invalid} dòng không hợp lệ` : '',
          ].filter(Boolean);
          message.success(`Đã thêm ${created} monitor mới${extras.length ? ` (${extras.join(', ')})` : ''}!`);
          onClose();
          onSaved();
        } else {
          message.error(res.data?.error || 'Lưu danh sách monitor thất bại');
        }
        return;
      }

      const payload = {
        id: editingMonitorId || undefined,
        targetUrl: monTargetUrl.trim(),
        targetName: monTargetName.trim() || undefined,
        customerTag: monCustomerTag.trim(),
        targetType: monTargetType,
        checkIntervalMinutes: monInterval,
        expiresAt,
        buffConfig,
        status: 'ACTIVE',
      };
      const res = await axios.post(`${workerBaseUrl}/api/buff-monitors`, payload);
      if (res.data?.success) {
        message.success(editingMonitorId ? 'Đã cập nhật monitor!' : 'Đã thêm monitor tự động mới!');
        onClose();
        onSaved();
      } else {
        message.error(res.data?.error || 'Lưu monitor thất bại');
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || err.message);
    } finally {
      setLoadingMonitors(false);
    }
  };

  const handleTestSpintaxInForm = () => {
    const lines = monCommentText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) {
      message.warning('Vui lòng nhập ít nhất 1 dòng bình luận hoặc Spintax!');
      return;
    }
    const samples: string[] = [];
    for (let i = 0; i < 4; i++) {
      const picked = lines[i % lines.length];
      samples.push(resolveSpintax(picked));
    }
    setSpintaxSampleOutputs(samples);
    message.info('Đã tạo 4 bình luận mẫu ngẫu nhiên từ Spintax!');
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={editingMonitorId ? 'Sửa monitor' : 'Thêm monitor'}
      footer={[
        <Button key="cancel" onClick={onClose}>
          Hủy
        </Button>,
        <Button key="submit" type="primary" loading={loadingMonitors} onClick={handleSaveMonitor}>
          {editingMonitorId
            ? 'Lưu thay đổi'
            : monInputMode === 'bulk'
            ? `Thêm ${bulkLineCount > 0 ? `${bulkLineCount} ` : ''}monitor`
            : 'Bắt đầu theo dõi'}
        </Button>,
      ]}
      width={560}
      className="dark-modal"
    >
      <div className="space-y-5 py-1 text-slate-200">
        {/* TARGET */}
        <section className="space-y-3">
          {!editingMonitorId && (
            <div className="flex items-center justify-between gap-2">
              <Segmented
                size="small"
                value={monInputMode}
                onChange={(val) => setMonInputMode(val as 'single' | 'bulk')}
                options={[
                  { value: 'single', label: '1 link' },
                  { value: 'bulk', label: 'Nhiều Page (hàng loạt)' },
                ]}
              />
              {monInputMode === 'bulk' && (
                <span className="text-[11px] text-slate-400">
                  {bulkLineCount} dòng · áp dụng chung gói VIP bên dưới
                </span>
              )}
            </div>
          )}

          {!editingMonitorId && monInputMode === 'bulk' ? (
            <>
              <Input.TextArea
                autoFocus
                rows={5}
                placeholder={
                  'Dán tối đa 200 link Fanpage / Group (mỗi dòng 1 link).\n' +
                  'Hoặc nhập kèm tên: Tên shop | https://www.facebook.com/tenpage'
                }
                value={monBulkUrlsText}
                onChange={(e) => setMonBulkUrlsText(e.target.value)}
                className="font-mono text-xs"
              />
              <div className="flex gap-2">
                <Input
                  placeholder="Nhãn khách hàng chung (VD: Khách A)"
                  maxLength={60}
                  value={monCustomerTag}
                  onChange={(e) => setMonCustomerTag(e.target.value)}
                  className="flex-1"
                />
                <Select
                  value={monTargetType}
                  onChange={(val) => setMonTargetType(val)}
                  className="w-40"
                  options={[
                    { value: 'PAGE', label: 'Mặc định: Fanpage' },
                    { value: 'GROUP', label: 'Mặc định: Group' },
                    { value: 'PROFILE', label: 'Mặc định: Profile' },
                  ]}
                />
              </div>
            </>
          ) : (
            <>
              <Input
                autoFocus
                size="large"
                placeholder="Dán link Fanpage hoặc Group"
                value={monTargetUrl}
                onChange={(e) => {
                  const url = e.target.value;
                  setMonTargetUrl(url);
                  if (/facebook\.com\/groups\//i.test(url)) setMonTargetType('GROUP');
                  else if (/facebook\.com\//i.test(url) && monTargetType === 'GROUP') setMonTargetType('PAGE');
                }}
              />
              <div className="flex gap-2">
                <Input
                  placeholder="Tên gợi nhớ (không bắt buộc)"
                  value={monTargetName}
                  onChange={(e) => setMonTargetName(e.target.value)}
                  className="flex-1"
                />
                <Input
                  placeholder="Nhãn khách hàng (VD: Khách A)"
                  maxLength={60}
                  value={monCustomerTag}
                  onChange={(e) => setMonCustomerTag(e.target.value)}
                  className="w-44"
                />
                <Select
                  value={monTargetType}
                  onChange={(val) => setMonTargetType(val)}
                  className="w-36"
                  options={[
                    { value: 'PAGE', label: 'Fanpage' },
                    { value: 'GROUP', label: 'Group' },
                    { value: 'PROFILE', label: 'Profile' },
                  ]}
                />
              </div>
            </>
          )}
          {monTargetType === 'GROUP' && (
            <div className="text-[11px] text-slate-500">Group kín: ít nhất một via phải là thành viên.</div>
          )}
        </section>

        {/* VIP PLAN */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Like mỗi bài</label>
              <InputNumber
                min={5}
                max={500}
                value={monTargetLikes === 'ALL' ? null : monTargetLikes}
                onChange={(v) => setMonTargetLikes(v ? Number(v) : 'ALL')}
                placeholder={`Tối đa ${maxPagesPerPost || 150}`}
                className="!w-full"
              />
              <button
                type="button"
                className={`mt-1 text-[11px] ${monTargetLikes === 'ALL' ? 'text-cyan-400' : 'text-slate-500 hover:text-cyan-400'}`}
                onClick={() => setMonTargetLikes('ALL')}
              >
                {monTargetLikes === 'ALL' ? `✓ Đang dùng tối đa ${maxPagesPerPost || 150} page` : 'Dùng tối đa'}
              </button>
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Bài mỗi ngày</label>
              <InputNumber
                min={1}
                max={50}
                value={monMaxPostsPerDay}
                onChange={(v) => setMonMaxPostsPerDay(v || 5)}
                className="!w-full"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Thời hạn</label>
              <Select
                value={monExpiryDays}
                onChange={(v) => setMonExpiryDays(v)}
                className="w-full"
                options={[
                  ...([7, 15, 30, 60, 90, 0].includes(monExpiryDays) ? [] : [{ value: monExpiryDays, label: `Còn ${monExpiryDays} ngày` }]),
                  { value: 7, label: '7 ngày' },
                  { value: 15, label: '15 ngày' },
                  { value: 30, label: '30 ngày' },
                  { value: 60, label: '60 ngày' },
                  { value: 90, label: '90 ngày' },
                  { value: 0, label: 'Không giới hạn' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Cảm xúc</label>
              <Select
                value={monReaction}
                onChange={(val) => setMonReaction(val)}
                className="w-full"
                options={[
                  { value: 'RANDOM_POSITIVE', label: 'Like / Love / Care' },
                  { value: 'LIKE', label: 'Like' },
                  { value: 'LOVE', label: 'Love' },
                  { value: 'CARE', label: 'Care' },
                ]}
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Bắt đầu buff</label>
              <Select
                value={monDelayMinutes}
                onChange={(val) => setMonDelayMinutes(val)}
                className="w-full"
                options={[
                  { value: 0, label: 'Ngay khi thấy bài' },
                  { value: 3, label: 'Sau 3 phút' },
                  { value: 5, label: 'Sau 5 phút' },
                  { value: 10, label: 'Sau 10 phút' },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ON/OFF OPTIONS */}
        <section className="divide-y divide-slate-800 border-y border-slate-800">
          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <div className="text-sm text-slate-200">Mục tiêu thông minh (Smart Target)</div>
              <div className="text-[11px] text-slate-500">Chỉ buff phần like còn thiếu để đủ KPI (bỏ qua nếu bài đã đủ like)</div>
            </div>
            <Switch checked={monSmartTarget} onChange={setMonSmartTarget} />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <div className="text-sm text-slate-200">Bỏ qua bài đã đủ like</div>
              <div className="text-[11px] text-slate-500">Để 0 nếu không giới hạn; VD nhập 50 sẽ bỏ qua bài đã có ≥ 50 like</div>
            </div>
            <InputNumber
              size="small"
              min={0}
              max={100000}
              value={monMaxExistingReactions}
              onChange={(v) => setMonMaxExistingReactions(Number(v) || 0)}
              addonAfter="like"
              className="w-28"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <div className="text-sm text-slate-200">Nhỏ giọt like</div>
              <div className="text-[11px] text-slate-500">Like tăng dần như người thật</div>
            </div>
            <div className="flex items-center gap-2">
              {monEnableDripFeed && (
                <InputNumber
                  size="small"
                  min={5}
                  max={120}
                  value={monDripDurationMinutes}
                  onChange={(v) => setMonDripDurationMinutes(v || 20)}
                  addonAfter="phút"
                  className="w-28"
                />
              )}
              <Switch checked={monEnableDripFeed} onChange={(checked) => setMonEnableDripFeed(checked)} />
            </div>
          </div>

          <div className="py-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm text-slate-200">Bình luận</div>
                <div className="text-[11px] text-slate-500">Mỗi page một bình luận ngẫu nhiên (Spintax)</div>
              </div>
              <Switch checked={monEnableComment} onChange={setMonEnableComment} />
            </div>

            {monEnableComment && (
              <div className="space-y-2 pt-1">
                <Input.TextArea
                  rows={4}
                  value={monCommentText}
                  onChange={(e) => setMonCommentText(e.target.value)}
                  placeholder="Mỗi dòng một câu bình luận hoặc Spintax, VD: {Đẹp quá|Xịn quá} {shop|bạn} ơi"
                  className="font-mono text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {savedCommentTemplates.length > 0 ? (
                    <Select
                      size="small"
                      placeholder="Nạp mẫu đã lưu..."
                      className="w-44"
                      value={undefined}
                      onChange={(tplId) => {
                        const found = savedCommentTemplates.find((t) => t.id === tplId);
                        if (found) {
                          setMonCommentText(found.lines.join('\n'));
                          message.success(`Đã nạp mẫu "${found.name}"`);
                        }
                      }}
                      options={savedCommentTemplates.map((t) => ({
                        value: t.id,
                        label: `${t.name} (${t.lines.length})`,
                      }))}
                    />
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-3">
                    <Button
                      size="small"
                      type="link"
                      className="!p-0"
                      onClick={() => {
                        const sampleTmpls = SEEDING_NICHE_PRESETS['SALES']?.templates || [];
                        setMonCommentText(sampleTmpls.join('\n'));
                      }}
                    >
                      Mẫu bán hàng
                    </Button>
                    <Button size="small" onClick={handleTestSpintaxInForm}>
                      Xem trước
                    </Button>
                  </div>
                </div>

                {spintaxSampleOutputs.length > 0 && (
                  <div className="rounded-lg border border-slate-800 divide-y divide-slate-800/70">
                    {spintaxSampleOutputs.map((s, idx) => (
                      <div key={idx} className="px-3 py-1.5 text-xs text-slate-300">
                        {s}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ADVANCED */}
        <section>
          <button
            type="button"
            onClick={() => setMonShowAdvanced((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
          >
            <CaretRightOutlined className={`text-[10px] transition-transform ${monShowAdvanced ? 'rotate-90' : ''}`} />
            Nâng cao
            {!monShowAdvanced && (
              <span className="text-slate-600">
                · quét {monInterval}m · −{monVariancePercent}% · {monViaMode === 'ALL_VIAS' ? 'tất cả via' : 'via đầu tiên'}
              </span>
            )}
          </button>
          {monShowAdvanced && (
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-slate-400 mb-1 block">Quét mỗi</label>
                  <Select
                    value={monInterval}
                    onChange={(val) => setMonInterval(val)}
                    className="w-full"
                    options={[5, 10, 15, 30, 60].map((m) => ({ value: m, label: `${m} phút` }))}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 mb-1 block">Giảm ngẫu nhiên tối đa</label>
                  <Select
                    value={monVariancePercent}
                    onChange={(v) => setMonVariancePercent(v)}
                    className="w-full"
                    options={[
                      { value: 0, label: 'Không' },
                      { value: 5, label: '−5%' },
                      { value: 10, label: '−10%' },
                      { value: 15, label: '−15%' },
                      { value: 20, label: '−20%' },
                    ]}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 mb-1 block">Via thực hiện</label>
                  <Select
                    value={monViaMode}
                    onChange={(val) => setMonViaMode(val)}
                    className="w-full"
                    options={[
                      { value: 'ALL_VIAS', label: 'Tất cả via live' },
                      { value: 'CUSTOM', label: 'Via đầu tiên' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 mb-1 block">Chỉ buff bài chứa từ khóa</label>
                  <Input
                    size="small"
                    placeholder="VD: khai trương, ưu đãi (cách bởi dấu phẩy)"
                    value={monIncludeKeywords}
                    onChange={(e) => setMonIncludeKeywords(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 mb-1 block">Loại trừ bài chứa từ khóa</label>
                  <Input
                    size="small"
                    placeholder="VD: livestream, tuyển dụng, minigame"
                    value={monExcludeKeywords}
                    onChange={(e) => setMonExcludeKeywords(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
