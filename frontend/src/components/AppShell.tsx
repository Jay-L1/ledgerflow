import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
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
  ChevronLeft,
  ChevronRight,
  KeyRound,
  CheckCheck,
  Sun,
  Moon,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiFetch, fmtDate } from '../api/client';
import { NotificationItem } from '../types';
import { Modal, ROLE_LABELS } from './UI';

export const AppShell: React.FC = () => {
  const { user, hasRole, logout, setAuthUser } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifWrapRef = useRef<HTMLDivElement>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  // Close notifications popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (notifWrapRef.current && !notifWrapRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationItem[]; unread: number }>('/api/notifications'),
    refetchInterval: 30_000,
    enabled: !loggingOut,
  });

  const canViewDashboard = hasRole('boss', 'finance', 'hr');

  const { data: dashMeta } = useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: () => apiFetch<any>('/api/dashboard/overview'),
    staleTime: 20_000,
    enabled: !loggingOut && canViewDashboard,
  });

  const unread = notifData?.unread ?? 0;
  const pendingReview = canViewDashboard ? (dashMeta?.kpi?.pending_review ?? 0) : 0;

  // Dashboard hidden for pure sales/leader; System Settings exclusively open to Admin (boss)
  const navItems = [
    { to: '/', label: '经营概览', icon: LayoutGrid, show: canViewDashboard, end: true },
    { to: '/projects', label: '项目列表', icon: FolderKanban, show: true },
    {
      to: '/payments',
      label: '付款',
      icon: ReceiptText,
      show: true,
      badge: pendingReview > 0 ? String(pendingReview) : '',
    },
    { to: '/receipts', label: '回款', icon: Wallet, show: true },
    { to: '/commissions', label: '提成', icon: Percent, show: true },
    { to: '/directory', label: '客户与供应商', icon: Building2, show: true },
    { to: '/data-tools', label: '数据报表与导入', icon: FileSpreadsheet, show: true },
    {
      to: '/settings',
      label: '系统设置',
      icon: SlidersHorizontal,
      show: hasRole('boss'),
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

  // V2 Rule #12: Smooth full-screen transition animation before redirecting to login
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setNotifOpen(false);
    setMobileOpen(false);
    const minWait = new Promise((r) => setTimeout(r, 620));
    try {
      await Promise.all([logout(), minWait]);
    } catch {
      await minWait;
    }
    navigate('/login', { replace: true });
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
      // Plan 3 revokes all Redis tokens on password change -> smoothly redirect to login
      setLoggingOut(true);
      await new Promise((r) => setTimeout(r, 550));
      setAuthUser(null);
      navigate('/login', { replace: true });
    } catch (ex: any) {
      setPwMsg(ex?.message || '修改失败');
    }
  };

  const roleText = (user?.roles || []).map((r) => ROLE_LABELS[r] || r).join(' · ');

  const renderSidebar = (collapsed: boolean) => (
    <div className={`flex flex-col justify-between h-full ${collapsed ? 'px-2.5 py-4' : 'p-4'}`}>
      <div className="space-y-6">
        <div className={`flex items-center pt-1 ${collapsed ? 'justify-center' : 'px-2'}`}>
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
            <div
              className="w-8 h-8 rounded-[10px] flex items-center justify-center font-semibold text-xs shrink-0"
              style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
              title={collapsed ? 'LedgerFlow 台账' : undefined}
            >
              LF
            </div>
            {!collapsed && (
              <span className="text-[14px] font-semibold tracking-tight whitespace-nowrap" style={{ color: 'var(--c-text)' }}>
                LedgerFlow 台账
              </span>
            )}
          </div>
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
                className={`rail-tip-wrap rounded-[10px] flex items-center text-[13px] font-medium transition-colors duration-150 ${
                  collapsed ? 'w-10 h-10 mx-auto justify-center relative' : 'w-full px-3 py-2 justify-between'
                }`}
                style={({ isActive }) => ({
                  background: isActive ? 'var(--c-primary-soft)' : 'transparent',
                  color: isActive ? 'var(--c-primary)' : 'var(--c-text-2)',
                })}
              >
                {({ isActive }) => (
                  <>
                    <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        style={{ color: isActive ? 'var(--c-primary)' : 'var(--c-text-3)' }}
                      />
                      {!collapsed && <span className="whitespace-nowrap">{item.label}</span>}
                    </span>
                    {!collapsed && item.badge && (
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
                    {collapsed && item.badge && (
                      <span
                        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full"
                        style={{ background: 'var(--c-primary)' }}
                      />
                    )}
                    {collapsed && (
                      <span className="rail-tip">
                        {item.label}
                        {item.badge ? ` (${item.badge})` : ''}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {collapsed ? (
        <div className="flex flex-col items-center gap-1.5">
          <div className="rail-tip-wrap">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold select-none"
              style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
            >
              {user?.real_name?.slice(0, 1) || 'U'}
            </div>
            <span className="rail-tip">
              {user?.real_name}（{roleText}）
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPwOpen(true)}
            className="rail-tip-wrap icon-btn w-8 h-8"
            style={{ color: 'var(--c-text-3)' }}
            aria-label="修改密码"
          >
            <KeyRound size={14} strokeWidth={1.5} />
            <span className="rail-tip">修改密码</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="rail-tip-wrap icon-btn w-8 h-8"
            style={{ color: 'var(--c-text-3)' }}
            aria-label="退出登录"
          >
            <LogOut size={14} strokeWidth={1.5} />
            <span className="rail-tip">退出登录</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className="p-3 rounded-[12px] flex items-center justify-between gap-2 transition-colors"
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
                className="icon-btn w-7 h-7"
                style={{ color: 'var(--c-text-3)' }}
              >
                <KeyRound size={14} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={handleLogout}
                title="退出登录"
                className="icon-btn w-7 h-7"
                style={{ color: 'var(--c-text-3)' }}
              >
                <LogOut size={14} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex transition-colors duration-200" style={{ background: 'var(--c-bg)' }}>
      {/* Desktop Icon Rail Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen relative z-40 transition-[width] duration-200 ease-out ${
          railCollapsed ? 'w-16' : 'w-56'
        }`}
        style={{
          background: 'var(--c-sidebar)',
          borderRight: '1px solid var(--c-hairline)',
        }}
      >
        {renderSidebar(railCollapsed)}
        {/* Edge Circular Toggle Button */}
        <button
          type="button"
          onClick={() => setRailCollapsed((v) => !v)}
          title={railCollapsed ? '展开导航栏' : '收起为图标栏'}
          aria-label={railCollapsed ? '展开导航栏' : '收起为图标栏'}
          className="absolute -right-3 top-6 z-40 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-colors"
          style={{
            background: 'var(--c-surface)',
            color: 'var(--c-text-2)',
            border: '1px solid var(--c-hairline-strong)',
            boxShadow: '0 2px 6px rgba(15, 23, 42, 0.08)',
          }}
        >
          {railCollapsed ? (
            <ChevronRight size={13} strokeWidth={1.8} />
          ) : (
            <ChevronLeft size={13} strokeWidth={1.8} />
          )}
        </button>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex anim-backdrop"
          style={{ background: 'var(--c-backdrop)' }}
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 h-full"
            style={{ background: 'var(--c-sidebar)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebar(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className="h-14 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 transition-colors duration-200"
          style={{ background: 'var(--c-surface)', borderBottom: '1px solid var(--c-hairline)' }}
        >
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden icon-btn w-8 h-8"
              style={{ color: 'var(--c-text-2)' }}
              aria-label="打开导航菜单"
            >
              <Menu size={18} strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Dark Mode Toggle (Soft Dusk Slate C) */}
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? '切换为浅色雾蓝模式' : '切换为暗色海盐灰蓝模式'}
              aria-label="切换明暗主题"
              className="icon-btn px-2.5 h-8 gap-1.5 text-xs"
            >
              {isDark ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
              <span className="hidden sm:inline">{isDark ? '浅色' : '暗色'}</span>
            </button>

            <div ref={notifWrapRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="icon-btn w-8 h-8 relative"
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
                <div className="pop-panel absolute right-0 top-11 w-80 sm:w-96 z-40 overflow-hidden">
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
                          className="w-full px-4 py-3 text-left hover-row cursor-pointer block"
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
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1380px] w-full mx-auto">
          <div key={location.pathname} className="anim-page">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Password Modal */}
      <Modal open={pwOpen} title="修改登录密码" onClose={() => setPwOpen(false)} widthClass="max-w-sm">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div
            className="p-3 rounded-[10px] text-xs"
            style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
          >
            修改密码后，当前及所有其他设备的登录令牌将立即失效并自动返回登录页。
          </div>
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
              保存并重新登录
            </button>
          </div>
        </form>
      </Modal>

      {/* V2 Rule #12: Logout Smooth Transition Overlay */}
      {loggingOut && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center anim-backdrop"
          style={{ background: 'var(--c-bg)' }}
        >
          <div className="text-center space-y-3 anim-modal">
            <div
              className="w-12 h-12 mx-auto rounded-[14px] flex items-center justify-center"
              style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
            >
              <Loader2 size={22} strokeWidth={1.8} className="spin-slow" />
            </div>
            <div className="text-sm font-medium" style={{ color: 'var(--c-text)' }}>
              正在安全退出登录
            </div>
            <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>
              已销毁当前会话令牌，即将返回登录页...
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
