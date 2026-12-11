import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Send, Search, ChevronDown, ChevronRight, ChevronsUpDown } from 'lucide-react';
import { apiFetch, fmtPercent, fmtDate } from '../api/client';
import { Modal, StatusPill, ROLE_LABELS } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { MultiSelect } from '../components/MultiSelect';
import { SegmentedTabs } from '../components/SegmentedTabs';

// V2 Rule #10: Disallow creating admin (boss) accounts through UI
const CREATABLE_ROLES = ['sales', 'leader', 'finance', 'hr'] as const;

export const SettingsPage: React.FC = () => {
  const qc = useQueryClient();

  const [tab, setTab] = useState<'users' | 'rates' | 'webhooks' | 'audit'>('users');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [userSearch, setUserSearch] = useState<string>('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [deptsExpanded, setDeptsExpanded] = useState<boolean>(false);
  const [userModal, setUserModal] = useState(false);
  const [userErr, setUserErr] = useState('');
  const [userForm, setUserForm] = useState({
    username: '',
    password: '',
    real_name: '',
    department_id: 0,
    roles: ['sales'] as string[],
    commission_rate: '10',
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

  const allCollapsed =
    groupedUsers.length > 0 && groupedUsers.every((g) => Boolean(collapsedGroups[g.groupKey]));

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllGroups = () => {
    if (allCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groupedUsers) next[g.groupKey] = true;
      setCollapsedGroups(next);
    }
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
                    onClick={() => setDeptFilter(active ? 'all' : String(d.id))}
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
                    className="text-xs bg-transparent outline-none w-48 sm:w-56"
                    style={{ color: 'var(--c-text)' }}
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                </div>
                <div className="w-44">
                  <CustomSelect
                    size="sm"
                    value={deptFilter}
                    searchable={false}
                    onChange={setDeptFilter}
                    options={[
                      { value: 'all', label: '全部小组' },
                      ...(deptsData?.items || []).map((d: any) => ({
                        value: String(d.id),
                        label: d.name,
                      })),
                      { value: 'none', label: '管理与职能（未分组）' },
                    ]}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                {groupedUsers.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAllGroups}
                    className="btn-ghost text-xs py-1.5"
                  >
                    <ChevronsUpDown size={13} strokeWidth={1.6} />
                    <span>{allCollapsed ? '全部展开' : '全部折叠'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUserErr('');
                    setUserForm({
                      username: '',
                      password: '',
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
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">姓名 / 用户名</th>
                    <th scope="col">角色</th>
                    <th scope="col">提成比例</th>
                    <th scope="col">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                        未找到匹配的员工或小组
                      </td>
                    </tr>
                  ) : (
                    groupedUsers.map((g) => {
                      const isCollapsed = !userSearch.trim() && Boolean(collapsedGroups[g.groupKey]);
                      return (
                        <React.Fragment key={g.groupKey}>
                          <tr>
                            <td
                              colSpan={4}
                              onClick={() => toggleGroup(g.groupKey)}
                              className="py-2 px-4 text-xs font-semibold cursor-pointer select-none"
                              style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                            >
                              <span className="inline-flex items-center gap-1.5">
                                {isCollapsed ? (
                                  <ChevronRight size={14} strokeWidth={1.8} style={{ color: 'var(--c-text-3)' }} />
                                ) : (
                                  <ChevronDown size={14} strokeWidth={1.8} style={{ color: 'var(--c-text-3)' }} />
                                )}
                                <span>{g.groupName}</span>
                                <span
                                  className="num font-normal px-1.5 py-0.2 rounded-[5px] text-[11px]"
                                  style={{ background: 'var(--c-surface)', color: 'var(--c-text-3)' }}
                                >
                                  {g.users.length} 人
                                </span>
                              </span>
                            </td>
                          </tr>
                          {!isCollapsed &&
                            g.users.map((u: any) => {
                              const isSales = (u.roles || []).includes('sales');
                              const isLeader = (u.roles || []).includes('leader');
                              const hasCommission = isSales || isLeader;
                              const rawRate = isLeader ? Number(u.leader_commission_rate) : Number(u.member_commission_rate);
                              const basisHint = isLeader && isSales ? '总/净利润' : isLeader ? '按净利润' : '按总利润';
                              return (
                                <tr key={u.id}>
                                  <td>
                                    <div className="font-medium">{u.real_name}</div>
                                    <div className="text-[11px] mono" style={{ color: 'var(--c-text-3)' }}>{u.username}</div>
                                  </td>
                                  <td>{(u.roles || []).map((r: string) => ROLE_LABELS[r] || r).join(' · ')}</td>
                                  <td>
                                    {hasCommission ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <input
                                          key={`${u.id}-${rawRate}`}
                                          type="number"
                                          step="0.01"
                                          min="0"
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
                                  </td>
                                  <td>
                                    <StatusPill label={u.status === 'active' ? '正常' : '已停用'} tone={u.status === 'active' ? 'pos' : 'neutral'} />
                                  </td>
                                </tr>
                              );
                            })}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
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
            if (userForm.roles.length === 0) {
              setUserErr('请至少分配一个角色');
              return;
            }
            try {
              await apiFetch('/api/settings/users', {
                method: 'POST',
                body: JSON.stringify({
                  username: userForm.username,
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
              <input required className="field-input" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>姓名 *</label>
              <input required className="field-input" value={userForm.real_name} onChange={(e) => setUserForm({ ...userForm, real_name: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>初始密码（≥6位）*</label>
              <input required minLength={6} type="password" className="field-input" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
            </div>
            <div>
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
    </div>
  );
};
