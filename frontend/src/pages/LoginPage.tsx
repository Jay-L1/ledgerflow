import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { UserInfo } from '../types';

const DEMO_ACCOUNTS = [
  { username: 'boss', label: '成老师 · 管理员/财务' },
  { username: 'finance', label: '林财务 · 财务' },
  { username: 'hr', label: '陈人事 · 人事' },
  { username: 'leader', label: '暮色 · 业务一组组长' },
  { username: 'sales', label: '晓晓 · 业务员' },
];

export const LoginPage: React.FC = () => {
  const { setAuthUser } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [username, setUsername] = useState('boss');
  const [password, setPassword] = useState('123456');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: UserInfo }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthUser(res.user);
      navigate('/', { replace: true });
    } catch (ex: any) {
      setError(ex?.message || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6 relative transition-colors duration-200"
      style={{ background: 'var(--c-bg)' }}
    >
      <button
        type="button"
        onClick={toggleTheme}
        className="icon-btn fixed top-5 right-5 px-3 h-9 gap-1.5 text-xs"
        style={{ background: 'var(--c-surface)', boxShadow: 'var(--shadow-card)' }}
      >
        {isDark ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
        <span>{isDark ? '浅色模式' : '暗色模式'}</span>
      </button>

      <div className="w-full max-w-[400px] space-y-6 anim-page">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-[12px] flex items-center justify-center font-semibold text-sm"
            style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
          >
            LF
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
              LedgerFlow 台账系统
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--c-text-3)' }}>
              项目成本、回款、利润与提成管理
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="surface-card p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
              账号
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              className="field-input"
              placeholder="请输入用户名"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
              密码
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              className="field-input"
              placeholder="请输入密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div className="text-xs px-3 py-2 rounded-[8px]" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
            {loading ? '登录中...' : '登录系统'}
          </button>

          <div className="pt-4 border-t space-y-2" style={{ borderColor: 'var(--c-hairline)' }}>
            <div className="text-[11px]" style={{ color: 'var(--c-text-3)' }}>
              测试角色快捷填入（初始密码均为 123456）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword('123456');
                  }}
                  className="px-2.5 py-1 rounded-[6px] text-xs cursor-pointer transition-colors"
                  style={{
                    background: username === acc.username ? 'var(--c-primary-soft)' : 'var(--c-elevated)',
                    color: username === acc.username ? 'var(--c-primary)' : 'var(--c-text-2)',
                  }}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
