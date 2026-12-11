import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  Send,
  Search,
  ChevronRight,
  ChevronsUpDown,
  RefreshCw,
  Copy,
  Check,
  Pencil,
} from 'lucide-react';
import { apiFetch, fmtPercent, fmtDate } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Modal, StatusPill, ROLE_LABELS } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { MultiSelect } from '../components/MultiSelect';
import { SegmentedTabs } from '../components/SegmentedTabs';

// V2 Rule #10: Disallow creating admin (boss) accounts through UI
const CREATABLE_ROLES = ['sales', 'leader', 'finance', 'hr'] as const;

const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function generateRandomPassword(length = 10): string {
  const bytes = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * PASSWORD_CHARS.length);
  }
  return Array.from(bytes, (b) => PASSWORD_CHARS[b % PASSWORD_CHARS.length]).join('');
}

export const SettingsPage: React.FC = () => {
  const qc = useQueryClient();
  const { user: currentUser } = useAuth();

  const [tab, setTab] = useState<'users' | 'rates' | 'webhooks' | 'audit'>('users');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [userSearch, setUserSearch] = useState<string>('');
  // Default all employee groups to collapsed (empty map = all collapsed)
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [deptsExpanded, setDeptsExpanded] = useState<boolean>(false);
  const [userModal, setUserModal] = useState(false);
  const [userErr, setUserErr] = useState('');
  const [copiedPw, setCopiedPw] = useState(false);
  const [userForm, setUserForm] = useState({
    username: '',
    password: '',
    real_name: '',
    department_id: 0,
    roles: ['sales'] as string[],
    commission_rate: '10',
  });
  const [editUserModal, setEditUserModal] = useState(false);
  const [editUserErr, setEditUserErr] = useState('');
  const [editCopiedPw, setEditCopiedPw] = useState(false);
  const [editUserForm, setEditUserForm] = useState({
    id: 0,
    username: '',
    real_name: '',
    department_id: 0,
    status: 'active',
    new_password: '',
  });
  const [deptName, setDeptName] = useState('');
  const [chForm, setChForm] = useState({ name: '', fee_rate_pct: '', has_fee: false });
  const [taxForm, setTaxForm] = useState({ name: '', tax_rate_pct: '6', is_enabled: true });
  const [whForm, setWhForm] = useState({ name: '财务审批通知群', provider: 'feishu', webhook_url: '', is_enabled: true });
  const [msg, setMsg] = useState('');

  const { data: usersData } = useQuery({
    queryKey: ['settings', 'users'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/users'),
  });
  const { data: deptsData } = useQuery({
    queryKey: ['settings', 'departments'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/departments'),
  });
  const { data: chData } = useQuery({
    queryKey: ['settings', 'channels'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/channels'),
  });
  const { data: taxData } = useQuery({
    queryKey: ['settings', 'tax-rules'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/tax-rules'),
  });
  const { data: whData } = useQuery({
    queryKey: ['settings', 'webhooks'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/webhooks'),
  });
  const { data: auditData } = useQuery({
    queryKey: ['settings', 'audit-logs'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/audit-logs'),
    enabled: tab === 'audit',
  });

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ['settings'] });
    await qc.invalidateQueries({ queryKey: ['meta'] });
  };

  // V2 Rule #8 + Search & Collapse: Group users by department with name/username/group search
  const groupedUsers = useMemo(() => {
    const raw = usersData?.items || [];
    const q = userSearch.trim().toLowerCase();
    const filtered = raw.filter((u: any) => {
      if (deptFilter === 'none') {
        if (u.department_id) return false;
      } else if (deptFilter !== 'all') {
        if (String(u.department_id) !== deptFilter) return false;
      }
      if (!q) return true;
      const gName = (u.department?.name || '管理与职能（未分组）').toLowerCase();
      return (
        (u.real_name || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        gName.includes(q)
      );
    });
    const map = new Map<string, { groupKey: string; groupName: string; users: any[] }>();
    for (const u of filtered) {
      const gKey = u.department?.id ? String(u.department.id) : 'none';
      const gName = u.department?.name || '管理与职能（未分组）';
      if (!map.has(gKey)) map.set(gKey, { groupKey: gKey, groupName: gName, users: [] });
      map.get(gKey)!.users.push(u);
    }
    return Array.from(map.values());
  }, [usersData?.items, deptFilter, userSearch]);

  const allExpanded =
    groupedUsers.length > 0 && groupedUsers.every((g) => Boolean(expandedGroups[g.groupKey]));

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllGroups = () => {
    if (allExpanded) {
      setExpandedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groupedUsers) next[g.groupKey] = true;
      setExpandedGroups(next);
    }
  };

  const copyText = async (text: string, onDone: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(true);
      setTimeout(() => onDone(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const openEditUser = (u: any) => {
    setEditUserErr('');
    setEditCopiedPw(false);
    setEditUserForm({
      id: u.id,
      username: u.username,
      real_name: u.real_name || '',
      department_id: u.department_id || 0,
      status: u.status || 'active',
      new_password: '',
    });
    setEditUserModal(true);
  };

  const filteredDepts = useMemo(() => {
    const list = deptsData?.items || [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((d: any) => (d.name || '').toLowerCase().includes(q));
  }, [deptsData?.items, userSearch]);

  return (
    <div className="space-y-4">
      <SegmentedTabs
        value={tab}
        onChange={(next) => {
          setMsg('');
          setTab(next);
        }}
        items={[
          { key: 'users', label: '小组、员工与提成比例' },
          { key: 'rates', label: '付款渠道与税费规则' },
          { key: 'webhooks', label: 'Webhook 通知配置' },
          { key: 'audit', label: '操作审计日志' },
        ]}
      />

      {msg && (
        <div className="px-4 py-2 rounded-[10px] text-xs" style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}>
          {msg}
        </div>
      )}

      {/* Tab 1: Users & Departments (Grouped, Searchable, Collapsible + Unified Commission Rate) */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="surface-card px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <span className="text-xs font-medium shrink-0" style={{ color: 'var(--c-text-2)' }}>
                现有小组（{(deptsData?.items || []).length}）：
              </span>
              {(deptsExpanded ? filteredDepts : filteredDepts.slice(0, 8)).map((d: any) => {
                const active = deptFilter === String(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      const nextFilter = active ? 'all' : String(d.id);
                      setDeptFilter(nextFilter);
                      if (!active) {
                        setExpandedGroups((prev) => ({ ...prev, [String(d.id)]: true }));
                      }
                    }}
                    className="px-2.5 py-1 rounded-[6px] text-xs cursor-pointer transition-colors"
                    style={{
                      background: active ? 'var(--c-primary-soft)' : 'var(--c-elevated)',
                      color: active ? 'var(--c-primary)' : 'var(--c-text-2)',
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    {d.name}
                  </button>
                );
              })}
              {filteredDepts.length > 8 && (
                <button
                  type="button"
                  onClick={() => setDeptsExpanded((v) => !v)}
                  className="text-xs cursor-pointer px-2 py-1"
                  style={{ color: 'var(--c-primary)' }}
                >
                  {deptsExpanded ? '收起' : `展开其余 ${filteredDepts.length - 8} 个`}
                </button>
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!deptName.trim()) return;
                await apiFetch('/api/settings/departments', { method: 'POST', body: JSON.stringify({ name: deptName }) });
                setDeptName('');
                await refreshAll();
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <input className="field-input w-40" placeholder="新小组名称" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
              <button type="submit" className="btn-ghost text-xs whitespace-nowrap shrink-0">新增小组</button>
            </form>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--c-hairline)' }}>
              <div className="flex flex-wrap items-center gap-2.5">
                <div
                  className="flex items-center gap-2 px-3 py-1.5 rounded-[10px]"
                  style={{ background: 'var(--c-surface)', boxShadow: '0 0 0 1px var(--c-hairline-strong)' }}
                >
                  <Search size={14} strokeWidth={1.5} style={{ color: 'var(--c-text-3)' }} />
                  <input
                    type="text"
                    placeholder="按姓名、用户名或小组名搜索..."
                    className="text-xs bg-transparent outline-none w-52 sm:w-64"
                    style={{ color: 'var(--c-text)' }}
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                </div>
                {deptFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setDeptFilter('all')}
                    className="text-xs cursor-pointer px-2 py-1 rounded-[6px]"
                    style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
                  >
                    清除小组筛选
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {groupedUsers.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={allExpanded}
                    onClick={toggleAllGroups}
                    className="btn-ghost text-xs py-1.5"
                  >
                    <ChevronsUpDown size={13} strokeWidth={1.6} />
                    <span>{allExpanded ? '全部折叠' : '全部展开'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUserErr('');
                    setCopiedPw(false);
                    setUserForm({
                      username: '',
                      password: generateRandomPassword(10),
                      real_name: '',
                      department_id: deptsData?.items?.[0]?.id || 0,
                      roles: ['sales'],
                      commission_rate: '10',
                    });
                    setUserModal(true);
                  }}
                  className="btn-primary text-xs py-1.5"
                >
                  <Plus size={14} strokeWidth={1.75} />
                  <span>创建账号</span>
                </button>
              </div>
            </div>
            <div className="data-table-wrap">
              <div className="min-w-[680px]">
                {/* Fixed-column header: never shifts horizontally when any group opens or closes */}
                <div
                  className="staff-grid px-2.5 py-[11px] text-[11px] font-medium tracking-[0.03em] border-b"
                  style={{
                    background: 'var(--c-surface)',
                    color: 'var(--c-text-3)',
                    borderColor: 'var(--c-hairline)',
                  }}
                >
                  <div className="px-2">姓名 / 用户名</div>
                  <div className="px-2">角色</div>
                  <div className="px-2">提成比例</div>
                  <div className="px-2">状态</div>
                  <div className="px-2 text-right">操作</div>
                </div>

                {groupedUsers.length === 0 ? (
                  <div className="py-10 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                    未找到匹配的员工或小组
                  </div>
                ) : (
                  <div>
                    {groupedUsers.map((g, groupIdx) => {
                      const isExpanded = Boolean(userSearch.trim()) || Boolean(expandedGroups[g.groupKey]);
                      return (
                        <div
                          key={g.groupKey}
                          style={{
                            borderTop: groupIdx === 0 ? 'none' : '1px solid var(--c-hairline)',
                          }}
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleGroup(g.groupKey)}
                            className="accordion-trigger"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <ChevronRight size={14} strokeWidth={1.8} className="accordion-chevron" />
                              <span>{g.groupName}</span>
                              <span
                                className="num font-normal px-1.5 py-0.5 rounded-[5px] text-[11px] leading-none"
                                style={{ background: 'var(--c-surface)', color: 'var(--c-text-3)' }}
                              >
                                {g.users.length} 人
                              </span>
                            </span>
                          </button>

                          <div
                            className="accordion-panel"
                            data-open={isExpanded ? 'true' : 'false'}
                            aria-hidden={!isExpanded}
                          >
                            <div className="accordion-panel-inner">
                              <div className="accordion-panel-content">
                                {g.users.map((u: any) => {
                                  const isSales = (u.roles || []).includes('sales');
                                  const isLeader = (u.roles || []).includes('leader');
                                  const hasCommission = isSales || isLeader;
                                  const rawRate = isLeader ? Number(u.leader_commission_rate) : Number(u.member_commission_rate);
                                  const basisHint = isLeader && isSales ? '总/净利润' : isLeader ? '按净利润' : '按总利润';
                                  return (
                                    <div
                                      key={u.id}
                                      className="staff-grid px-2.5 py-[11px] text-[13px] hover-row border-t"
                                      style={{
                                        borderColor: 'var(--c-hairline)',
                                        color: 'var(--c-text)',
                                      }}
                                    >
                                      <div className="px-2 min-w-0">
                                        <div className="font-medium truncate">{u.real_name}</div>
                                        <div className="text-[11px] mono truncate" style={{ color: 'var(--c-text-3)' }}>
                                          {u.username}
                                        </div>
                                      </div>
                                      <div className="px-2 whitespace-nowrap">
                                        {(u.roles || []).map((r: string) => ROLE_LABELS[r] || r).join(' · ')}
                                      </div>
                                      <div className="px-2 whitespace-nowrap">
                                        {hasCommission ? (
                                          <div className="inline-flex items-center gap-1.5">
                                            <input
                                              key={`${u.id}-${rawRate}`}
                                              type="number"
                                              step="0.01"
                                              min="0"
                                              tabIndex={isExpanded ? 0 : -1}
                                              defaultValue={Number((rawRate * 100).toFixed(2))}
                                              onBlur={async (e) => {
                                                const pct = Number(e.target.value);
                                                if (!Number.isNaN(pct) && pct >= 0) {
                                                  await apiFetch(`/api/settings/users/${u.id}`, {
                                                    method: 'PUT',
                                                    body: JSON.stringify({ commission_rate: (pct / 100).toFixed(4) }),
                                                  });
                                                  setMsg(`已更新 ${u.real_name} 提成比例为 ${pct}%`);
                                                  await refreshAll();
                                                }
                                              }}
                                              className="field-input w-20 num py-1 text-right"
                                            />
                                            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>
                                            <span className="text-[11px]" style={{ color: 'var(--c-text-3)' }}>
                                              （{basisHint}）
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>—</span>
                                        )}
                                      </div>
                                      <div className="px-2 whitespace-nowrap">
                                        <StatusPill label={u.status === 'active' ? '正常' : '已停用'} tone={u.status === 'active' ? 'pos' : 'neutral'} />
                                      </div>
                                      <div className="px-2 text-right whitespace-nowrap">
                                        <button
                                          type="button"
                                          tabIndex={isExpanded ? 0 : -1}
                                          onClick={() => openEditUser(u)}
                                          className="inline-flex items-center gap-1 text-xs cursor-pointer px-2 py-1 rounded-[6px] hover-row"
                                          style={{ color: 'var(--c-primary)' }}
                                        >
                                          <Pencil size={12} strokeWidth={1.6} />
                                          <span>编辑</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Payment Channels & Tax Rules (V2 Rules #4 & #5) */}
      {tab === 'rates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="surface-card p-5 space-y-4">
            <h2 className="text-[15px] font-medium">付款渠道与手续费率</h2>
            <div className="space-y-2">
              {(chData?.items || []).map((ch: any) => {
                const hasFee = Boolean(ch.is_flex_employment) || Number(ch.fee_rate) > 0;
                return (
                  <div key={ch.id} className="p-3 rounded-[10px] flex items-center justify-between text-xs" style={{ background: 'var(--c-elevated)' }}>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{ch.name}</span>
                      {hasFee && (
                        <span className="px-1.5 py-0.5 rounded text-[11px]" style={{ background: 'var(--c-warn-soft)', color: 'var(--c-warn)' }}>
                          含手续费
                        </span>
                      )}
                    </div>
                    {/* V2 Rule #4: Channels without fee do NOT display fee rate fields */}
                    {hasFee && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          defaultValue={Number((Number(ch.fee_rate) * 100).toFixed(2))}
                          onBlur={async (e) => {
                            const pct = Number(e.target.value);
                            if (!Number.isNaN(pct) && pct >= 0) {
                              await apiFetch(`/api/settings/channels/${ch.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({ fee_rate: (pct / 100).toFixed(4), is_flex_employment: pct > 0 }),
                              });
                              setMsg(`已更新 ${ch.name} 手续费率为 ${pct}%`);
                              await refreshAll();
                            }
                          }}
                          className="field-input w-20 num py-1 text-right"
                        />
                        <span style={{ color: 'var(--c-text-3)' }}>%</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* V2 Rule #4: Hide fee rate by default; only reveal when checkbox is ticked */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const rateDec = chForm.has_fee ? ((Number(chForm.fee_rate_pct) || 0) / 100).toFixed(4) : '0.0000';
                await apiFetch('/api/settings/channels', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: chForm.name,
                    is_flex_employment: chForm.has_fee,
                    fee_rate: rateDec,
                  }),
                });
                setChForm({ name: '', fee_rate_pct: '', has_fee: false });
                setMsg('新付款渠道已添加');
                await refreshAll();
              }}
              className="space-y-2.5 pt-3 border-t"
              style={{ borderColor: 'var(--c-hairline)' }}
            >
              <div className="flex items-center gap-2">
                <input
                  required
                  className="field-input flex-1"
                  placeholder="新渠道名称"
                  value={chForm.name}
                  onChange={(e) => setChForm({ ...chForm, name: e.target.value })}
                />
                {chForm.has_fee && (
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0"
                      className="field-input w-24 num text-right"
                      placeholder="如 5.8"
                      value={chForm.fee_rate_pct}
                      onChange={(e) => setChForm({ ...chForm, fee_rate_pct: e.target.value })}
                    />
                    <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>
                  </div>
                )}
                <button type="submit" className="btn-ghost text-xs whitespace-nowrap shrink-0">
                  新增渠道
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--c-text-2)' }}>
                <input
                  type="checkbox"
                  checked={chForm.has_fee}
                  onChange={(e) => setChForm({ ...chForm, has_fee: e.target.checked, fee_rate_pct: e.target.checked ? '5.8' : '' })}
                />
                <span>本渠道包含手续费</span>
              </label>
            </form>
          </div>

          {/* V2 Rule #5: Tax base is always paid cost — no base selector or base display */}
          <div className="surface-card p-5 space-y-4">
            <h2 className="text-[15px] font-medium">项目税费规则</h2>
            <div className="space-y-2">
              {(taxData?.items || []).map((r: any) => (
                <div key={r.id} className="p-3 rounded-[10px] flex items-center justify-between gap-2 text-xs" style={{ background: 'var(--c-elevated)' }}>
                  <div className="font-medium">{r.name}</div>
                  <div className="flex items-center gap-2.5">
                    <span className="num font-semibold">{fmtPercent(r.tax_rate, true)}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/settings/tax-rules/${r.id}`, {
                          method: 'PUT',
                          body: JSON.stringify({ is_enabled: !r.is_enabled }),
                        });
                        await refreshAll();
                      }}
                      className="cursor-pointer"
                    >
                      <StatusPill label={r.is_enabled ? '启用' : '停用'} tone={r.is_enabled ? 'pos' : 'neutral'} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/settings/tax-rules/${r.id}`, { method: 'DELETE' });
                        await refreshAll();
                      }}
                      className="cursor-pointer"
                      style={{ color: 'var(--c-text-3)' }}
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const rateDec = ((Number(taxForm.tax_rate_pct) || 0) / 100).toFixed(4);
                await apiFetch('/api/settings/tax-rules', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: taxForm.name,
                    tax_rate: rateDec,
                    is_enabled: true,
                  }),
                });
                setTaxForm({ name: '', tax_rate_pct: '6', is_enabled: true });
                setMsg('新税费规则已添加');
                await refreshAll();
              }}
              className="flex items-center gap-2 pt-3 border-t"
              style={{ borderColor: 'var(--c-hairline)' }}
            >
              <input
                required
                className="field-input flex-1"
                placeholder="税项名称（如：印花税）"
                value={taxForm.name}
                onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })}
              />
              <div className="flex items-center gap-1 shrink-0">
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  className="field-input w-24 num text-right"
                  placeholder="税率"
                  value={taxForm.tax_rate_pct}
                  onChange={(e) => setTaxForm({ ...taxForm, tax_rate_pct: e.target.value })}
                />
                <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>
              </div>
              <button type="submit" className="btn-ghost text-xs whitespace-nowrap shrink-0">
                新增税项
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Tab 3: Webhooks */}
      {tab === 'webhooks' && (
        <div className="surface-card p-5 space-y-4">
          <h2 className="text-[15px] font-medium">飞书 / 企业微信群机器人 Webhook 通知</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/settings/webhooks', { method: 'POST', body: JSON.stringify(whForm) });
              setMsg('Webhook 配置已保存');
              await refreshAll();
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-3">
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>机器人名称</label>
              <input required className="field-input" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>平台</label>
              <CustomSelect
                value={whForm.provider}
                searchable={false}
                onChange={(v) => setWhForm({ ...whForm, provider: v })}
                options={[
                  { value: 'feishu', label: '飞书机器人' },
                  { value: 'wecom', label: '企业微信' },
                ]}
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>Webhook URL</label>
              <input required className="field-input" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..." value={whForm.webhook_url} onChange={(e) => setWhForm({ ...whForm, webhook_url: e.target.value })} />
            </div>
            <button type="submit" className="btn-primary sm:col-span-2">保存配置</button>
          </form>

          {(whData?.items || []).map((w: any) => (
            <div key={w.id} className="p-3 rounded-[10px] flex items-center justify-between text-xs" style={{ background: 'var(--c-elevated)' }}>
              <div className="min-w-0">
                <div className="font-medium">{w.name}（{w.provider}）</div>
                <div className="mono truncate" style={{ color: 'var(--c-text-3)' }}>{w.webhook_url}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/settings/webhooks/${w.id}/test`, { method: 'POST' });
                    setMsg('测试消息已发送');
                  } catch (ex: any) {
                    setMsg(ex?.message || '发送失败');
                  }
                }}
                className="btn-ghost text-xs py-1 shrink-0"
              >
                <Send size={13} strokeWidth={1.5} />
                <span>发送测试</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Tab 4: Audit Logs */}
      {tab === 'audit' && (
        <div className="surface-card overflow-hidden">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">操作人</th>
                  <th scope="col">模块</th>
                  <th scope="col">动作</th>
                  <th scope="col">对象</th>
                  <th scope="col">变更摘要</th>
                </tr>
              </thead>
              <tbody>
                {(auditData?.items || []).map((lg: any) => (
                  <tr key={lg.id}>
                    <td className="num text-xs">{fmtDate(lg.created_at)}</td>
                    <td className="font-medium">{lg.operator?.real_name || `#${lg.operator_id}`}</td>
                    <td>{lg.module}</td>
                    <td className="mono text-xs">{lg.action}</td>
                    <td className="mono text-xs">{lg.target_type}#{lg.target_id}</td>
                    <td className="text-xs max-w-md truncate" style={{ color: 'var(--c-text-2)' }}>{lg.detail_json}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create User Modal (V2 Rules #2 & #10 + Style 3C MultiSelect) */}
      <Modal open={userModal} title="创建员工账号" onClose={() => setUserModal(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setUserErr('');
            const trimmedUsername = userForm.username.trim();
            if (!/^[A-Za-z0-9]{1,20}$/.test(trimmedUsername)) {
              setUserErr('登录用户名仅支持大小写字母、数字或手机号，且长度不超过 20 位');
              return;
            }
            if (userForm.roles.length === 0) {
              setUserErr('请至少分配一个角色');
              return;
            }
            try {
              await apiFetch('/api/settings/users', {
                method: 'POST',
                body: JSON.stringify({
                  username: trimmedUsername,
                  password: userForm.password,
                  real_name: userForm.real_name,
                  department_id: userForm.department_id || null,
                  roles: userForm.roles,
                  commission_rate:
                    userForm.roles.includes('sales') || userForm.roles.includes('leader')
                      ? ((Number(userForm.commission_rate) || 0) / 100).toFixed(4)
                      : '0.0000',
                }),
              });
              setUserModal(false);
              setMsg(`已创建员工账号 ${userForm.real_name}`);
              await refreshAll();
            } catch (ex: any) {
              setUserErr(ex?.message || '创建失败');
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>登录用户名 *</label>
              <input
                required
                maxLength={20}
                pattern="[A-Za-z0-9]{1,20}"
                title="仅支持大小写字母、数字或手机号，长度不超过 20 位"
                placeholder="字母、数字或手机号（≤20位）"
                className="field-input mono"
                value={userForm.username}
                onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>姓名 *</label>
              <input required className="field-input" value={userForm.real_name} onChange={(e) => setUserForm({ ...userForm, real_name: e.target.value })} />
            </div>
            <div className="col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs" style={{ color: 'var(--c-text-2)' }}>初始随机密码（≥6位，可自定义）*</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUserForm({ ...userForm, password: generateRandomPassword(10) });
                      setCopiedPw(false);
                    }}
                    className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    style={{ color: 'var(--c-primary)' }}
                  >
                    <RefreshCw size={11} strokeWidth={1.8} />
                    <span>重新生成</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(userForm.password, setCopiedPw)}
                    className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    style={{ color: copiedPw ? 'var(--c-pos)' : 'var(--c-text-2)' }}
                  >
                    {copiedPw ? <Check size={11} strokeWidth={2} /> : <Copy size={11} strokeWidth={1.6} />}
                    <span>{copiedPw ? '已复制' : '复制密码'}</span>
                  </button>
                </div>
              </div>
              <input
                required
                minLength={6}
                type="text"
                className="field-input mono"
                value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>所属小组</label>
              <CustomSelect
                value={String(userForm.department_id)}
                searchable={false}
                onChange={(v) => setUserForm({ ...userForm, department_id: Number(v) })}
                options={[
                  { value: '0', label: '管理与职能（不限小组）' },
                  ...(deptsData?.items || []).map((d: any) => ({
                    value: String(d.id),
                    label: d.name,
                  })),
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>分配角色（可多选）*</label>
            <MultiSelect
              values={userForm.roles}
              onChange={(roles) => setUserForm({ ...userForm, roles })}
              placeholder="点击选择角色"
              options={CREATABLE_ROLES.map((rc) => ({
                value: rc,
                label: ROLE_LABELS[rc],
              }))}
            />
            <div className="text-[11px] mt-1.5" style={{ color: 'var(--c-text-3)' }}>
              管理员（老板）账号须由技术人员在数据库中配置，不可通过页面添加。
            </div>
          </div>

          {(userForm.roles.includes('sales') || userForm.roles.includes('leader')) && (
            <div className="p-3 rounded-[10px] space-y-1.5" style={{ background: 'var(--c-elevated)' }}>
              <label className="block text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                提成比例（%）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="field-input num w-32"
                  value={userForm.commission_rate}
                  onChange={(e) => setUserForm({ ...userForm, commission_rate: e.target.value })}
                />
                <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>
                <span className="text-[11px]" style={{ color: 'var(--c-text-3)' }}>
                  {userForm.roles.includes('leader') && !userForm.roles.includes('sales')
                    ? '按项目净利润计提（季度 10 号发放）'
                    : userForm.roles.includes('sales') && !userForm.roles.includes('leader')
                    ? '按项目总利润计提（月度 10 号发放）'
                    : '组员按总利润、组长按净利润分别计提'}
                </span>
              </div>
            </div>
          )}

          {userErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{userErr}</div>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUserModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">创建账号</button>
          </div>
        </form>
      </Modal>

      {/* Edit Employee Info Modal: Name / Department / Status / Optional Password Reset */}
      <Modal
        open={editUserModal}
        title={`编辑员工信息 · ${editUserForm.username}`}
        onClose={() => setEditUserModal(false)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setEditUserErr('');
            const trimmedPw = editUserForm.new_password.trim();
            if (trimmedPw && trimmedPw.length < 6) {
              setEditUserErr('新密码长度至少为 6 位');
              return;
            }
            try {
              await apiFetch(`/api/settings/users/${editUserForm.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                  real_name: editUserForm.real_name,
                  department_id: editUserForm.department_id,
                  status: editUserForm.status,
                }),
              });
              if (trimmedPw) {
                await apiFetch(`/api/settings/users/${editUserForm.id}/reset-password`, {
                  method: 'POST',
                  body: JSON.stringify({ new_password: trimmedPw }),
                });
              }
              setEditUserModal(false);
              setMsg(
                trimmedPw
                  ? `已更新 ${editUserForm.real_name} 的信息并重置登录密码（原会话已强制下线）`
                  : `已更新员工 ${editUserForm.real_name} 的信息`
              );
              await refreshAll();
            } catch (ex: any) {
              setEditUserErr(ex?.message || '保存失败');
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>姓名 *</label>
              <input
                required
                className="field-input"
                value={editUserForm.real_name}
                onChange={(e) => setEditUserForm({ ...editUserForm, real_name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>所属小组</label>
              <CustomSelect
                value={String(editUserForm.department_id)}
                searchable={false}
                onChange={(v) => setEditUserForm({ ...editUserForm, department_id: Number(v) })}
                options={[
                  { value: '0', label: '管理与职能（未分组）' },
                  ...(deptsData?.items || []).map((d: any) => ({
                    value: String(d.id),
                    label: d.name,
                  })),
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>账号状态</label>
            <CustomSelect
              value={editUserForm.status}
              searchable={false}
              disabled={editUserForm.id === currentUser?.id}
              onChange={(v) => setEditUserForm({ ...editUserForm, status: v })}
              options={[
                { value: 'active', label: '正常（允许登录）' },
                { value: 'disabled', label: '已停用（立即强制下线并禁止登录）' },
              ]}
            />
            {editUserForm.id === currentUser?.id && (
              <div className="text-[11px] mt-1" style={{ color: 'var(--c-text-3)' }}>
                不可停用当前正在登录的管理员账号。
              </div>
            )}
          </div>

          <div className="p-3 rounded-[10px] space-y-2" style={{ background: 'var(--c-elevated)' }}>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                重置登录密码（留空则不修改）
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditUserForm({ ...editUserForm, new_password: generateRandomPassword(10) });
                    setEditCopiedPw(false);
                  }}
                  className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--c-primary)' }}
                >
                  <RefreshCw size={11} strokeWidth={1.8} />
                  <span>生成随机密码</span>
                </button>
                {editUserForm.new_password && (
                  <button
                    type="button"
                    onClick={() => copyText(editUserForm.new_password, setEditCopiedPw)}
                    className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    style={{ color: editCopiedPw ? 'var(--c-pos)' : 'var(--c-text-2)' }}
                  >
                    {editCopiedPw ? <Check size={11} strokeWidth={2} /> : <Copy size={11} strokeWidth={1.6} />}
                    <span>{editCopiedPw ? '已复制' : '复制'}</span>
                  </button>
                )}
              </div>
            </div>
            <input
              type="text"
              placeholder="输入新密码（至少 6 位）或点击上方生成随机密码"
              className="field-input mono"
              value={editUserForm.new_password}
              onChange={(e) => setEditUserForm({ ...editUserForm, new_password: e.target.value })}
            />
          </div>

          {editUserErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{editUserErr}</div>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditUserModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存修改</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
