import React, { useEffect } from 'react';
import { Button, Modal, Progress } from 'antd';
import { CheckOutlined, CloudDownloadOutlined } from '@ant-design/icons';
import { installUpdate, restartApp, setUpdateDialog, startUpdateChecks, useAppUpdate } from '../update/appUpdate';

const mb = (bytes: number) => (bytes / 1048576).toFixed(1).replace('.', ',');

export const AutoUpdateModal: React.FC = () => {
  const { phase, version, notes, downloaded, total, error, dialogOpen } = useAppUpdate();
  useEffect(startUpdateChecks, []);

  const working = phase === 'downloading' || phase === 'installing';
  const ready = phase === 'ready';
  if (!version) return null;

  return (
    <Modal
      open={dialogOpen}
      closable={!working && !ready}
      keyboard={!working && !ready}
      maskClosable={false}
      onCancel={() => setUpdateDialog(false)}
      footer={null}
      width={420}
      centered
    >
      <div className="text-center">
        <div
          className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-[20px] text-[28px] text-white"
          style={{ background: ready ? 'linear-gradient(160deg, #4fd68b, #18985a)' : 'linear-gradient(160deg, #55a5ff, #1668e3)' }}
        >
          {ready ? <CheckOutlined /> : <CloudDownloadOutlined />}
        </div>
        <h2 className="m-0 text-xl font-bold text-white">{ready ? 'Đã cập nhật xong' : `Có bản mới ${version}`}</h2>
        <p className="m-0 mt-1.5 text-sm text-slate-300">
          {ready
            ? 'Mở lại app để dùng bản mới.'
            : phase === 'installing'
            ? 'Đang cài, đợi chút nhé…'
            : phase === 'downloading'
            ? 'Bài đang chạy vẫn chạy bình thường trong lúc tải.'
            : 'Tải ngầm, chỉ tạm dừng vài giây lúc cài.'}
        </p>
      </div>

      {!working && !ready && notes && (
        <div className="mt-5 max-h-40 overflow-y-auto whitespace-pre-line rounded-xl bg-white/10 px-4 py-3 text-[13px] text-slate-200">{notes}</div>
      )}

      {working && (
        <div className="mt-6">
          <Progress
            percent={phase === 'installing' ? 100 : total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0}
            status="active"
            showInfo={total > 0 && phase === 'downloading'}
          />
          {phase === 'downloading' && (
            <div className="mt-1 text-center text-xs tabular-nums text-slate-400">
              {total > 0 ? `${mb(downloaded)} / ${mb(total)} MB` : `${mb(downloaded)} MB`}
            </div>
          )}
        </div>
      )}

      {error && <div className="mt-4 text-center text-[13px] text-rose-300" role="alert">{error}</div>}

      {!working && (
        <div className="mt-6 flex gap-3">
          {/* After the install the backend is closed, so reopening is the only way on */}
          {!ready && <Button size="large" className="flex-1" onClick={() => setUpdateDialog(false)}>Để sau</Button>}
          <Button size="large" type="primary" className="flex-1" onClick={ready ? restartApp : installUpdate}>
            {ready ? 'Mở lại app' : error ? 'Thử lại' : 'Cập nhật'}
          </Button>
        </div>
      )}
    </Modal>
  );
};
