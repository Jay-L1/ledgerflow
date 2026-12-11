import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Send } from 'lucide-react';
import { apiFetch, fmtPercent, fmtDate } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Modal, StatusPill, ROLE_LABELS } from '../components/UI';

const ALL_ROLES = ['sales', 'leader', 'finance', 'hr', 'boss'] as const;

export const SettingsPage: React.FC = () => {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const isBoss = hasRole('boss');
  const isHR = hasRole('hr', 'boss');
  const isFin = hasRole('finance', 'boss');

  const [tab, setTab] = useState<'users' | 'rates' | 'webhooks' | 'audit'>(isBoss || isHR ? 'users' : 'rates');
  const [userModal, setUserModal] = useState(false);
  const [userForm, setUserForm] = useState({
    username: '',
    password: '',
    real_name: '',
    department_id: 0,
    roles: ['sales'] as string[],
    member_commission_rate: '0.1000',
    leader_commission_rate: '0.1500',
  });
  const [deptName, setDeptName] = useState('');
  const [chForm, setChForm] = useState({ name: '', fee_rate: '0.0000', is_flex_employment: false });
  const [taxForm, setTaxForm] = useState({ name: '', tax_rate: '0.0600', base_type: 'all_cost', is_enabled: true });
  const [whForm, setWhForm] = useState({ name: '财务审批通知群', provider: 'feishu', webhook_url: '', is_enabled: true });
  const [msg, setMsg] = useState('');

  const { data: usersData } = useQuery({
    queryKey: ['settings', 'users'],
    queryFn: () => apiFetch<{ items: any[] }>('/api/settings/users'),
    enabled: isHR || isFin,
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
    enabled: isBoss,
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

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
        系统设置与费率配置
      </h1>

      <div className="flex flex-wrap items-center gap-1.5" role="tablist">
        {[
          { id: 'users', label: '小组、用户与提成比例', show: isHR || isFin },
          { id: 'rates', label: '付款渠道费率与税费规则', show: isFin },
          { id: 'webhooks', label: 'Webhook 通知配置', show: isBoss },
          { id: 'audit', label: '操作审计日志', show: isBoss || isFin || isHR },
        ]
          .filter((x) => x.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setMsg('');
                setTab(t.id as any);
              }}
              className="px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
              style={{
                background: tab === t.id ? 'var(--c-primary-soft)' : 'var(--c-surface)',
                color: tab === t.id ? 'var(--c-primary)' : 'var(--c-text-2)',
                boxShadow: tab === t.id ? 'none' : '0 0 0 1px var(--c-hairline)',
              }}
            >
              {t.label}
            </button>
          ))}
      </div>

      {msg && (
        <div className="px-4 py-2 rounded-[10px] text-xs" style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}>
          {msg}
        </div>
      )}

      {/* Users & Departments */}
      {tab === 'users' && (
        <div className="space-y-4">
          {isBoss && (
            <div className="surface-card p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>现有小组：</span>
                {(deptsData?.items || []).map((d: any) => (
                  <span key={d.id} className="px-2.5 py-1 rounded-[6px] text-xs" style={{ background: 'var(--c-elevated)' }}>
                    {d.name}
                  </span>
                ))}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!deptName.trim()) return;
                  await apiFetch('/api/settings/departments', { method: 'POST', body: JSON.stringify({ name: deptName }) });
                  setDeptName('');
                  await refreshAll();
                }}
                className="flex items-center gap-2"
              >
                <input className="field-input w-40" placeholder="新小组名称" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
                <button type="submit" className="btn-ghost text-xs whitespace-nowrap shrink-0">新增小组</button>
              </form>
            </div>
          )}

          <div className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 flex items-center justify-between border-b" style={{ borderColor: 'var(--c-hairline)' }}>
              <span className="text-sm font-medium">员工账号与提成比例（修改仅影响未完结项目）</span>
              {isBoss && (
                <button type="button" onClick={() => setUserModal(true)} className="btn-primary text-xs py-1.5">
                  <Plus size={14} strokeWidth={1.75} />
                  <span>创建账号</span>
                </button>
              )}
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">姓名 / 用户名</th>
                    <th scope="col">所属小组</th>
                    <th scope="col">角色</th>
                    <th scope="col">组员提成比例</th>
                    <th scope="col">组长提成比例</th>
                    <th scope="col">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {(usersData?.items || []).map((u: any) => (
                    <tr key={u.id}>
                      <td>
                        <div className="font-medium">{u.real_name}</div>
                        <div className="text-[11px] mono" style={{ color: 'var(--c-text-3)' }}>{u.username}</div>
                      </td>
                      <td>{u.department?.name || '—'}</td>
                      <td>{(u.roles || []).map((r: string) => ROLE_LABELS[r] || r).join(' · ')}</td>
                      <td>
                        {isHR ? (
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={Number(u.member_commission_rate) * 100}
                            onBlur={async (e) => {
                              const pct = Number(e.target.value);
                              if (!Number.isNaN(pct) && pct >= 0) {
                                await apiFetch(`/api/settings/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ member_commission_rate: (pct / 100).toFixed(4) }),
                                });
                                setMsg(`已更新 ${u.real_name} 组员提成比例为 ${pct}%`);
                                await refreshAll();
                              }
                            }}
                            className="field-input w-20 num py-1 text-right inline-block"
                          />
                        ) : (
                          <span className="num">{fmtPercent(u.member_commission_rate, true)}</span>
                        )}
                        {isHR && <span className="ml-1 text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>}
                      </td>
                      <td>
                        {isHR ? (
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={Number(u.leader_commission_rate) * 100}
                            onBlur={async (e) => {
                              const pct = Number(e.target.value);
                              if (!Number.isNaN(pct) && pct >= 0) {
                                await apiFetch(`/api/settings/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ leader_commission_rate: (pct / 100).toFixed(4) }),
                                });
                                setMsg(`已更新 ${u.real_name} 组长提成比例为 ${pct}%`);
                                await refreshAll();
                              }
                            }}
                            className="field-input w-20 num py-1 text-right inline-block"
                          />
                        ) : (
                          <span className="num">{fmtPercent(u.leader_commission_rate, true)}</span>
                        )}
                        {isHR && <span className="ml-1 text-xs" style={{ color: 'var(--c-text-3)' }}>%</span>}
                      </td>
                      <td>
                        <StatusPill label={u.status === 'active' ? '正常' : '已停用'} tone={u.status === 'active' ? 'pos' : 'neutral'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Payment Channels & Tax Rules */}
      {tab === 'rates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="surface-card p-5 space-y-4">
            <h2 className="text-[15px] font-medium">付款渠道与灵活就业手续费率</h2>
            <div className="space-y-2">
              {(chData?.items || []).map((ch: any) => (
                <div key={ch.id} className="p-3 rounded-[10px] flex items-center justify-between text-xs" style={{ background: 'var(--c-elevated)' }}>
                  <div>
                    <span className="font-medium">{ch.name}</span>
                    {ch.is_flex_employment && (
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[11px]" style={{ background: 'var(--c-warn-soft)', color: 'var(--c-warn)' }}>
                        灵活用工渠道
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      defaultValue={(Number(ch.fee_rate) * 100).toFixed(2)}
                      onBlur={async (e) => {
                        const pct = Number(e.target.value);
                        if (!Number.isNaN(pct) && pct >= 0) {
                          await apiFetch(`/api/settings/channels/${ch.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ fee_rate: (pct / 100).toFixed(4) }),
                          });
                          setMsg(`已更新 ${ch.name} 手续费率为 ${pct}%`);
                          await refreshAll();
                        }
                      }}
                      className="field-input w-20 num py-1 text-right"
                    />
                    <span style={{ color: 'var(--c-text-3)' }}>%</span>
                  </div>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/settings/channels', { method: 'POST', body: JSON.stringify(chForm) });
                setChForm({ name: '', fee_rate: '0.0000', is_flex_employment: false });
                await refreshAll();
              }}
              className="grid grid-cols-12 gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--c-hairline)' }}
            >
              <input required className="field-input col-span-5" placeholder="新渠道名称" value={chForm.name} onChange={(e) => setChForm({ ...chForm, name: e.target.value })} />
              <input className="field-input col-span-4 num" placeholder="费率(如0.058)" value={chForm.fee_rate} onChange={(e) => setChForm({ ...chForm, fee_rate: e.target.value })} />
              <button type="submit" className="btn-ghost col-span-3 text-xs">新增</button>
            </form>
          </div>

          <div className="surface-card p-5 space-y-4">
            <h2 className="text-[15px] font-medium">项目税费规则（可自由配置基数与税率）</h2>
            <div className="space-y-2">
              {(taxData?.items || []).map((r: any) => (
                <div key={r.id} className="p-3 rounded-[10px] flex items-center justify-between gap-2 text-xs" style={{ background: 'var(--c-elevated)' }}>
                  <div>
                    <div className="font-medium">{r.name}</div>
                    <div style={{ color: 'var(--c-text-3)' }}>
                      基数：{r.base_type === 'quote' ? '项目报价' : r.base_type === 'channel_cost' ? '指定渠道成本' : '全部已付款成本'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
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
                await apiFetch('/api/settings/tax-rules', { method: 'POST', body: JSON.stringify(taxForm) });
                setTaxForm({ name: '', tax_rate: '0.0600', base_type: 'all_cost', is_enabled: true });
                await refreshAll();
              }}
              className="grid grid-cols-12 gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--c-hairline)' }}
            >
              <input required className="field-input col-span-4" placeholder="税项名称" value={taxForm.name} onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })} />
              <input required className="field-input col-span-3 num" placeholder="税率0.06" value={taxForm.tax_rate} onChange={(e) => setTaxForm({ ...taxForm, tax_rate: e.target.value })} />
              <select className="field-input col-span-3" value={taxForm.base_type} onChange={(e) => setTaxForm({ ...taxForm, base_type: e.target.value })}>
                <option value="all_cost">全部成本</option>
                <option value="quote">项目报价</option>
              </select>
              <button type="submit" className="btn-ghost col-span-2 text-xs">新增</button>
            </form>
          </div>
        </div>
      )}

      {/* Webhooks */}
      {tab === 'webhooks' && isBoss && (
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
              <select className="field-input" value={whForm.provider} onChange={(e) => setWhForm({ ...whForm, provider: e.target.value })}>
                <option value="feishu">飞书机器人</option>
                <option value="wecom">企业微信</option>
              </select>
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

      {/* Audit Logs */}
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

      {/* Create User Modal */}
      <Modal open={userModal} title="创建员工账号" onClose={() => setUserModal(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiFetch('/api/settings/users', {
              method: 'POST',
              body: JSON.stringify({
                ...userForm,
                department_id: userForm.department_id || null,
              }),
            });
            setUserModal(false);
            await refreshAll();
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
              <select className="field-input" value={userForm.department_id} onChange={(e) => setUserForm({ ...userForm, department_id: Number(e.target.value) })}>
                <option value={0}>不限小组</option>
                {(deptsData?.items || []).map((d: any) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>分配角色（可多选）*</label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_ROLES.map((rc) => {
                const sel = userForm.roles.includes(rc);
                return (
                  <button
                    key={rc}
                    type="button"
                    onClick={() =>
                      setUserForm((p) => ({
                        ...p,
                        roles: sel ? p.roles.filter((x) => x !== rc) : [...p.roles, rc],
                      }))
                    }
                    className="px-2.5 py-1 rounded-[8px] text-xs cursor-pointer"
                    style={{
                      background: sel ? 'var(--c-primary-soft)' : 'var(--c-elevated)',
                      color: sel ? 'var(--c-primary)' : 'var(--c-text-2)',
                    }}
                  >
                    {ROLE_LABELS[rc]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUserModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">创建账号</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
