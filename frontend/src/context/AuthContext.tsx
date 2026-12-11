import React, { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { RoleCode, UserInfo } from '../types';

interface AuthContextValue {
  user: UserInfo | null;
  unreadNotifications: number;
  isLoading: boolean;
  hasRole: (...roles: RoleCode[]) => boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        return await apiFetch<{ user: UserInfo; unread_notifications: number }>('/api/auth/me');
      } catch {
        return null;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  const user = data?.user ?? null;
  const unreadNotifications = data?.unread_notifications ?? 0;

  const hasRole = (...roles: RoleCode[]) => {
    if (!user) return false;
    return roles.some((r) => user.roles.includes(r));
  };

  const refreshAuth = async () => {
    await qc.invalidateQueries({ queryKey: ['auth', 'me'] });
  };

  const logout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    qc.clear();
    await qc.invalidateQueries({ queryKey: ['auth', 'me'] });
  };

  return (
    <AuthContext.Provider value={{ user, unreadNotifications, isLoading, hasRole, refreshAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
