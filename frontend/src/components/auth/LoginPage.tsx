import React, { useState, useEffect } from 'react';
import { Form, Input, Button, message } from 'antd';
import api from '../../config/axios';
import { getMachineHwid } from '../../utils/tauriBridge';
import { CurrentUser, parseAuthResponse, saveSession } from '../../auth/session';

interface LoginPageProps {
  onLoginSuccess: (user: CurrentUser) => void;
}

type LoginTab = 'login' | 'license';

// Shared key so a new error replaces the old one instead of stacking on repeated clicks
const AUTH_MESSAGE_KEY = 'auth-message';
const LAST_USERNAME_KEY = 'viplike_last_username';
const DEFAULT_LOCKOUT_SEC = 60;

/** Backend returns 429 with "retry after N seconds" in the error message */
const parseLockoutSeconds = (errorText?: string): number => {
  const match = errorText?.match(/(\d+)\s*(?:giây|seconds?)/i);
  return match ? Number(match[1]) : DEFAULT_LOCKOUT_SEC;
};

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [activeTab, setActiveTab] = useState<LoginTab>('login');
  const [loading, setLoading] = useState(false);
  const [hwid, setHwid] = useState('');
  const [lockoutSec, setLockoutSec] = useState(0);
  // If the username is remembered, put the cursor straight into the password field
  const [lastUsername] = useState(() => localStorage.getItem(LAST_USERNAME_KEY) || '');
  const [form] = Form.useForm();
  const [licenseForm] = Form.useForm();

  useEffect(() => {
    getMachineHwid().then(setHwid);
  }, []);

  // Countdown for the temporary login lockout
  useEffect(() => {
    if (lockoutSec <= 0) return;
    const timer = setTimeout(() => setLockoutSec((sec) => sec - 1), 1000);
    return () => clearTimeout(timer);
  }, [lockoutSec]);

  const handleLoginSubmit = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        username: values.username.trim(),
        password: values.password,
      });
      const session = parseAuthResponse(res.data);
      if (session) {
        saveSession(session.token, session.user);
        localStorage.setItem(LAST_USERNAME_KEY, values.username.trim());
        message.success(`Chào ${session.user.fullName}, bạn đã đăng nhập!`);
        onLoginSuccess(session.user);
      } else {
        message.error({ content: res.data?.error || 'Đăng nhập thất bại', key: AUTH_MESSAGE_KEY });
      }
    } catch (err: any) {
      const errorText: string | undefined = err.response?.data?.error;
      if (err.response?.status === 429) {
        setLockoutSec(parseLockoutSeconds(errorText));
      }
      message.error({ content: errorText || err.message || 'Sai tên đăng nhập hoặc mật khẩu!', key: AUTH_MESSAGE_KEY });
    } finally {
      setLoading(false);
    }
  };

  const handleActivateLicense = async (values: { licenseKey: string }) => {
    setLoading(true);
    try {
      const res = await api.post('/license/activate', {
        licenseKey: values.licenseKey.trim(),
        hardwareHwid: hwid,
      });
      if (res.data?.success) {
        message.success('Đã kích hoạt bản quyền! Vui lòng đăng nhập để tiếp tục.');
        licenseForm.resetFields();
        setActiveTab('login');
      } else {
        message.error({ content: res.data?.error || 'Key không hợp lệ hoặc đã hết hạn.', key: AUTH_MESSAGE_KEY });
      }
    } catch (err: any) {
      message.error({ content: err.response?.data?.error || 'Kích hoạt license key thất bại.', key: AUTH_MESSAGE_KEY });
    } finally {
      setLoading(false);
    }
  };

  const inputClass = 'apple-auth-input';

  return (
    <div className="apple-auth min-h-screen flex flex-col text-white">
      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[380px]">
          {/* Brand */}
          <div className="flex flex-col items-center text-center mb-8">
            <img
              src="/logo.png"
              alt="VIP LIKE RADIANT"
              className="w-[72px] h-[72px] rounded-[18px] object-cover shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-5"
            />
            <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-white">
              {activeTab === 'login' ? 'Đăng nhập VIP LIKE' : 'Kích hoạt bản quyền'}
            </h1>
            <p className="mt-2 text-[15px] text-white/55">
              {activeTab === 'login'
                ? 'Dùng tài khoản của bạn để tiếp tục.'
                : 'Nhập key để kích hoạt trên máy này.'}
            </p>
          </div>

          {/* Segmented control */}
          <div className="apple-segmented mb-6" role="tablist">
            {(['login', 'license'] as LoginTab[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={activeTab === key ? 'is-active' : ''}
              >
                {key === 'login' ? 'Đăng nhập' : 'Bản quyền'}
              </button>
            ))}
          </div>

          {activeTab === 'login' ? (
            <Form
              key="login"
              form={form}
              layout="vertical"
              onFinish={handleLoginSubmit}
              initialValues={{ username: lastUsername }}
              requiredMark={false}
            >
              <div className="apple-field-group">
                <Form.Item
                  name="username"
                  rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
                  className="!mb-0"
                >
                  <Input
                    placeholder="Tên đăng nhập hoặc email"
                    autoComplete="username"
                    autoFocus={!lastUsername}
                    variant="borderless"
                    className={inputClass}
                  />
                </Form.Item>
                <div className="apple-field-divider" />
                <Form.Item
                  name="password"
                  rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
                  className="!mb-0"
                >
                  <Input.Password
                    placeholder="Mật khẩu"
                    autoComplete="current-password"
                    autoFocus={Boolean(lastUsername)}
                    variant="borderless"
                    className={inputClass}
                  />
                </Form.Item>
              </div>

              <Button
                type="primary"
                htmlType="submit"
                loading={loading}
                disabled={lockoutSec > 0}
                block
                className="apple-primary-btn mt-6"
              >
                {lockoutSec > 0 ? `Thử lại sau ${lockoutSec} giây` : 'Tiếp tục'}
              </Button>
            </Form>
          ) : (
            <Form
              key="license"
              form={licenseForm}
              layout="vertical"
              onFinish={handleActivateLicense}
              requiredMark={false}
            >
              <div className="apple-field-group">
                <div className="px-4 py-3">
                  <div className="text-[12px] text-white/50">Mã máy (HWID)</div>
                  <div className="font-mono text-[13px] text-white/85 truncate mt-0.5">
                    {hwid || 'Đang lấy HWID…'}
                  </div>
                </div>
                <div className="apple-field-divider" />
                <Form.Item
                  name="licenseKey"
                  rules={[{ required: true, message: 'Vui lòng nhập license key' }]}
                  className="!mb-0"
                >
                  <Input
                    placeholder="VIPLIKE-XXXX-XXXX-XXXX"
                    variant="borderless"
                    className={`${inputClass} font-mono uppercase`}
                  />
                </Form.Item>
              </div>

              <Button
                type="primary"
                htmlType="submit"
                loading={loading}
                block
                className="apple-primary-btn mt-6"
              >
                Kích hoạt
              </Button>
            </Form>
          )}
        </div>
      </main>

      <footer className="pb-6 text-center text-[12px] text-white/35">
        VIP LIKE Radiant · Phát triển bởi thanhphu
      </footer>
    </div>
  );
};

export default LoginPage;
