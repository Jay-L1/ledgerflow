import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { RoleCode, UserInfo } from '../types';

interface AuthContextValue {
  user: UserInfo | null;
  unreadNotifications: number;
  isLoading: boolean;
  hasRole: (...roles: RoleCode[]) => boolean;
  setAuthUser: (u: UserInfo | null) => void;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const qc = useQueryClient();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: UserInfo; unread_notifications: number }>('/api/auth/me');
      setUser(res.user);
      setUnreadNotifications(res.unread_notifications ?? 0);
    } catch {
      setUser(null);
      setUnreadNotifications(0);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const hasRole = useCallback(
    (...roles: RoleCode[]) => {
      if (!user) return false;
      return roles.some((r) => user.roles.includes(r));
    },
    [user]
  );

  const setAuthUser = useCallback(
    (u: UserInfo | null) => {
      qc.removeQueries();
      setUser(u);
      setUnreadNotifications(0);
      setIsLoading(false);
    },
    [qc]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      await qc.cancelQueries();
      qc.removeQueries();
      setUser(null);
      setUnreadNotifications(0);
    }
  }, [qc]);

  return (
    <AuthContext.Provider
      value={{ user, unreadNotifications, isLoading, hasRole, setAuthUser, refreshAuth, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
