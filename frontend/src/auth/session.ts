import { createContext, useContext } from 'react';

export interface CurrentUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: string;
  isDefaultPassword?: boolean;
}

export const TOKEN_KEY = 'viplike_token';
export const USER_KEY = 'viplike_user';
export const HWID_KEY = 'viplike_hwid';
/** Username already asked to replace the initial password since signing in */
export const PASSWORD_PROMPTED_KEY = 'viplike_password_prompted';
export const AUTH_EXPIRED_EVENT = 'viplike_auth_expired';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const getStoredUser = (): CurrentUser | null => {
  try {
    const saved = localStorage.getItem(USER_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
};

export const saveSession = (token: string, user: CurrentUser) => {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const saveUser = (user: CurrentUser) => {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const clearSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(PASSWORD_PROMPTED_KEY);
};

/**
 * Normalizes the backend's /auth/login response.
 * The backend returns both `{ token, user }` and `{ data: { token, ...user } }`, so read both shapes.
 */
export const parseAuthResponse = (body: any): { token: string; user: CurrentUser } | null => {
  const data = body?.data || body;
  const token = body?.token || data?.token;
  if (!token) return null;

  const raw = body?.user || data?.user || data;
  if (!raw?.username) return null;

  return {
    token,
    user: {
      id: raw.id,
      username: raw.username,
      email: raw.email || '',
      fullName: raw.fullName || raw.username,
      role: raw.role || 'USER',
      isDefaultPassword: Boolean(raw.isDefaultPassword || body.isDefaultPassword || data.isDefaultPassword),
    },
  };
};

export const isAdmin = (user: CurrentUser | null | undefined): boolean => user?.role === 'ADMIN';

export const CurrentUserContext = createContext<CurrentUser | null>(null);

export const useCurrentUser = (): CurrentUser | null => useContext(CurrentUserContext);
