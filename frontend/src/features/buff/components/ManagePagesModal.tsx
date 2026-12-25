import { useMemo, useState } from 'react';
import { Button, Input, List, Modal, Popconfirm, Select } from 'antd';
import { DeleteOutlined, SearchOutlined } from '@ant-design/icons';
import type { FanpageItem } from '../types';
import { extractPageId, getStoredPagesForVia, getViaKey } from '../utils';

export interface ManagePagesModalProps {
  managePagesModalOpen: boolean;
  onClose: () => void;
  fbAccounts: any[];
  targetViaForModal: number | 'CUSTOM';
  setTargetViaForModal: (v: number | 'CUSTOM') => void;
  currentModalPages: FanpageItem[];
  handleSavePagesForTargetVia: (pages: FanpageItem[]) => void;
  handleDeletePageForTargetVia: (pageId: string) => void;
  handleClearPagesForTargetVia: () => void;
}

/** Modal to declare & manage each Via's fixed i_user (Fanpage) list */
export default function ManagePagesModal({
  managePagesModalOpen,
  onClose,
  fbAccounts,
  targetViaForModal,
  setTargetViaForModal,
  currentModalPages,
  handleSavePagesForTargetVia,
  handleDeletePageForTargetVia,
  handleClearPagesForTargetVia,
}: ManagePagesModalProps) {
  const [bulkPagesText, setBulkPagesText] = useState<string>('');

  // Parse the Fanpage list from the bulk input box
  const parsedBulkPages = useMemo(() => {
    if (!bulkPagesText.trim()) return [];
    const lines = bulkPagesText.split('\n');
    const results: { pageName: string; platformAccountId: string }[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let id = '';
      let name = '';
      if (trimmed.includes('|')) {
        const parts = trimmed.split('|').map((p) => p.trim());
        const firstIsId = extractPageId(parts[0]);
        const secondIsId = extractPageId(parts[1]);
        if (firstIsId) {
          id = firstIsId;
          name = parts[1] || `Fanpage (${id.slice(-4)})`;
        } else if (secondIsId) {
          id = secondIsId;
          name = parts[0] || `Fanpage (${id.slice(-4)})`;
        }
      } else {
        const extracted = extractPageId(trimmed);
        if (extracted) {
          id = extracted;
          name = `Fanpage (${id.slice(-4)})`;
        }
      }
      if (id && !results.some((r) => r.platformAccountId === id)) {
        results.push({ pageName: name, platformAccountId: id });
      }
    }
    return results;
  }, [bulkPagesText]);

  const [search, setSearch] = useState('');
  const optionOf = (value: number | 'CUSTOM', name: string, key: string) => ({ value, label: `${name} · ${getStoredPagesForVia(key).length} Page` });
  const keyword = search.trim().toLowerCase();
  const shownPages = keyword ? currentModalPages.filter((p) => p.name.toLowerCase().includes(keyword) || p.id.includes(keyword)) : currentModalPages;

  const save = () => {
    handleSavePagesForTargetVia(
      parsedBulkPages.map((p) => ({
        id: p.platformAccountId,
        name: p.pageName,
        url: `https://www.facebook.com/profile.php?id=${p.platformAccountId}`,
      }))
    );
    setBulkPagesText('');
  };

  return (
    <Modal open={managePagesModalOpen} onCancel={onClose} footer={null} width={640} centered title="Page của Via">
      <Select
        className="w-full"
        size="large"
        showSearch
        optionFilterProp="label"
        aria-label="Chọn Via"
        value={targetViaForModal}
        onChange={setTargetViaForModal}
        options={[
          ...fbAccounts.map((a: any) => optionOf(a.id, a.pageName || a.platformAccountId, getViaKey(a))),
          optionOf('CUSTOM', 'Cookie nhập tay', 'custom_manual'),
        ]}
      />

      <Input.TextArea
        className="mt-4"
        autoSize={{ minRows: 2, maxRows: 8 }}
        value={bulkPagesText}
        onChange={(e) => setBulkPagesText(e.target.value)}
        placeholder="Thêm Page: dán link hoặc ID, mỗi dòng một Page"
        aria-label="Thêm Page"
      />
      {bulkPagesText.trim() && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-[13px] text-slate-300">
            {parsedBulkPages.length > 0 ? 'Đặt tên: ID | Tên Page' : 'Chưa nhận ra link hoặc ID nào'}
          </span>
          <Button type="primary" disabled={parsedBulkPages.length === 0} onClick={save}>
            Thêm {parsedBulkPages.length} Page
          </Button>
        </div>
      )}

      <div className="mt-5 flex items-center gap-3">
        <span className="shrink-0 text-sm font-semibold text-white">{currentModalPages.length} Page</span>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm Page"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="ml-auto max-w-[240px]"
        />
        {currentModalPages.length > 0 && (
          <Popconfirm
            title={`Xóa ${currentModalPages.length} Page khỏi Via này?`}
            okText="Xóa"
            cancelText="Không"
            okButtonProps={{ danger: true }}
            onConfirm={handleClearPagesForTargetVia}
          >
            <Button type="text" danger>Xóa hết</Button>
          </Popconfirm>
        )}
      </div>
      <List
        className="mt-2"
        size="small"
        dataSource={shownPages}
        rowKey="id"
        pagination={shownPages.length > 8 ? { pageSize: 8, showSizeChanger: false, size: 'small' } : false}
        locale={{ emptyText: <div className="py-6 text-sm text-slate-400">{keyword ? 'Không tìm thấy Page' : 'Via này chưa có Page'}</div> }}
        renderItem={(page) => (
          <List.Item className="!px-1">
            <span className="min-w-0 flex-1 truncate text-sm text-white" title={page.name}>{page.name}</span>
            <span className="mx-3 shrink-0 text-xs tabular-nums text-slate-400">{page.id}</span>
            <Button
              type="text"
              danger
              size="small"
              icon={<DeleteOutlined />}
              aria-label={`Gỡ ${page.name}`}
              onClick={() => handleDeletePageForTargetVia(page.id)}
            />
          </List.Item>
        )}
      />
    </Modal>
  );
}
