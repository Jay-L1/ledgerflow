import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutGrid,
  FolderKanban,
  ReceiptText,
  Wallet,
  Percent,
  Building2,
  FileSpreadsheet,
  SlidersHorizontal,
  Bell,
  LogOut,
  Menu,
  X,
  KeyRound,
  CheckCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, fmtDate } from '../api/client';
import { NotificationItem } from '../types';
import { Modal, ROLE_LABELS } from './UI';

export const AppShell: React.FC = () => {
  const { user, hasRole, logout } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState('');

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationItem[]; unread: number }>('/api/notifications'),
    refetchInterval: 30_000,
  });

  const { data: dashMeta } = useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: () => apiFetch<any>('/api/dashboard/overview'),
    staleTime: 20_000,
  });

  const unread = notifData?.unread ?? 0;
  const pendingReview = dashMeta?.kpi?.pending_review ?? 0;

  const navItems = [
    { to: '/', label: '经营概览', icon: LayoutGrid, show: true, end: true },
    { to: '/projects', label: '项目台账', icon: FolderKanban, show: true },
    {
      to: '/payments',
      label: '付款审核',
      icon: ReceiptText,
      show: true,
      badge: pendingReview > 0 ? String(pendingReview) : '',
    },
    { to: '/receipts', label: '回款记录', icon: Wallet, show: true },
    { to: '/commissions', label: '提成结算', icon: Percent, show: true },
    { to: '/directory', label: '客户与供应商', icon: Building2, show: true },
    { to: '/data-tools', label: '导入与导出', icon: FileSpreadsheet, show: true },
    {
      to: '/settings',
      label: '系统设置',
      icon: SlidersHorizontal,
      show: hasRole('boss', 'finance', 'hr'),
    },
  ].filter((n) => n.show);

  const handleMarkRead = async (n: NotificationItem) => {
    if (!n.is_read) {
      await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    }
    setNotifOpen(false);
    if (n.link_path) navigate(n.link_path);
  };

  const handleReadAll = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ old_password: oldPw, new_password: newPw }),
      });
      setOldPw('');
      setNewPw('');
      setPwOpen(false);
    } catch (ex: any) {
      setPwMsg(ex?.message || '修改失败');
    }
  };

  const roleText = (user?.roles || []).map((r) => ROLE_LABELS[r] || r).join(' · ');

  const SidebarContent = (
    <div className="flex flex-col justify-between h-full p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2 pt-1">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-[10px] flex items-center justify-center font-semibold text-xs shrink-0"
              style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
            >
              LF
            </div>
            <span className="text-[14px] font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
              LedgerFlow 台账
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ color: 'var(--c-text-3)' }}
            aria-label="关闭菜单"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <nav className="space-y-1" aria-label="主导航">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className="w-full px-3 py-2 rounded-[10px] flex items-center justify-between text-[13px] font-medium transition-colors"
                style={({ isActive }) => ({
                  background: isActive ? 'var(--c-primary-soft)' : 'transparent',
                  color: isActive ? 'var(--c-primary)' : 'var(--c-text-2)',
                })}
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5">
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        style={{ color: isActive ? 'var(--c-primary)' : 'var(--c-text-3)' }}
                      />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className="text-[11px] num px-1.5 py-0.5 rounded-[6px]"
                        style={{
                          background: isActive ? 'var(--c-surface)' : 'var(--c-elevated)',
                          color: isActive ? 'var(--c-primary)' : 'var(--c-text-3)',
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2">
        <div
          className="p-3 rounded-[12px] flex items-center justify-between gap-2"
          style={{ background: 'var(--c-elevated)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
              style={{ background: 'var(--c-surface)', color: 'var(--c-text-2)' }}
            >
              {user?.real_name?.slice(0, 1) || 'U'}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-medium truncate" style={{ color: 'var(--c-text)' }}>
                {user?.real_name}
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--c-text-3)' }}>
                {roleText}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              title="修改密码"
              className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-white"
              style={{ color: 'var(--c-text-3)' }}
            >
              <KeyRound size={14} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={logout}
              title="退出登录"
              className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-white"
              style={{ color: 'var(--c-text-3)' }}
            >
              <LogOut size={14} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--c-bg)' }}>
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:block w-56 shrink-0 sticky top-0 h-screen"
        style={{ background: 'var(--c-sidebar)', borderRight: '1px solid var(--c-hairline)' }}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          style={{ background: 'rgba(24, 32, 44, 0.30)' }}
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 h-full"
            style={{ background: 'var(--c-sidebar)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className="h-14 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30"
          style={{ background: 'var(--c-surface)', borderBottom: '1px solid var(--c-hairline)' }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
              style={{ color: 'var(--c-text-2)' }}
              aria-label="打开导航菜单"
            >
              <Menu size={18} strokeWidth={1.5} />
            </button>
            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>
              {user?.department?.name ? `${user.department.name} · ` : ''}
              {user?.real_name}（{roleText}）
            </span>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="w-8 h-8 rounded-lg flex items-center justify-center relative cursor-pointer transition-colors hover:bg-[#F1F3F6]"
              style={{ color: 'var(--c-text-2)' }}
              aria-label="站内通知"
            >
              <Bell size={16} strokeWidth={1.5} />
              {unread > 0 && (
                <span
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full"
                  style={{ background: 'var(--c-primary)' }}
                />
              )}
            </button>

            {notifOpen && (
              <div className="surface-card absolute right-0 top-11 w-80 sm:w-96 z-40 overflow-hidden">
                <div
                  className="px-4 py-3 flex items-center justify-between border-b"
                  style={{ borderColor: 'var(--c-hairline)' }}
                >
                  <span className="text-xs font-semibold" style={{ color: 'var(--c-text)' }}>
                    站内消息（{unread} 条未读）
                  </span>
                  {unread > 0 && (
                    <button
                      type="button"
                      onClick={handleReadAll}
                      className="text-xs inline-flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--c-primary)' }}
                    >
                      <CheckCheck size={13} strokeWidth={1.5} />
                      全部已读
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y" style={{ borderColor: 'var(--c-hairline)' }}>
                  {(notifData?.items || []).length === 0 ? (
                    <div className="p-6 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                      暂无消息通知
                    </div>
                  ) : (
                    (notifData?.items || []).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleMarkRead(n)}
                        className="w-full px-4 py-3 text-left hover:bg-[#F9FAFC] cursor-pointer block"
                        style={{ borderColor: 'var(--c-hairline)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-medium truncate flex items-center gap-1.5"
                            style={{ color: 'var(--c-text)' }}
                          >
                            {!n.is_read && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ background: 'var(--c-primary)' }}
                              />
                            )}
                            {n.title}
                          </span>
                          <span className="text-[11px] num shrink-0" style={{ color: 'var(--c-text-3)' }}>
                            {fmtDate(n.created_at)}
                          </span>
                        </div>
                        <p className="text-xs mt-1 line-clamp-2" style={{ color: 'var(--c-text-2)' }}>
                          {n.content}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1380px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      <Modal open={pwOpen} title="修改登录密码" onClose={() => setPwOpen(false)} widthClass="max-w-sm">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>
              原密码
            </label>
            <input
              type="password"
              required
              className="field-input"
              value={oldPw}
              onChange={(e) => setOldPw(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>
              新密码（至少 6 位）
            </label>
            <input
              type="password"
              required
              minLength={6}
              className="field-input"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
          </div>
          {pwMsg && (
            <div className="text-xs" style={{ color: 'var(--c-neg)' }}>
              {pwMsg}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPwOpen(false)} className="btn-ghost">
              取消
            </button>
            <button type="submit" className="btn-primary">
              保存密码
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
