import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, RefreshCw, CheckCircle2, Trash2 } from 'lucide-react';
import { apiFetch, fmtMoney, fmtPercent, fmtDate } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { CommissionBatch, CommissionItem } from '../types';
import { Modal, MoneyDisplay, StatusPill } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { SegmentedTabs, TabOption } from '../components/SegmentedTabs';

export const CommissionsPage: React.FC = () => {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canManage = hasRole('hr', 'boss');
  const canViewAll = hasRole('hr', 'finance', 'boss');
  // V2 Rule #9: "我的提成" is ONLY shown when logged-in user has sales or leader role
  const showMyTab = hasRole('sales', 'leader');

  const initialTab: 'my' | 'member_monthly' | 'leader_quarterly' = canViewAll
    ? 'member_monthly'
    : 'my';

  const [tab, setTab] = useState<'my' | 'member_monthly' | 'leader_quarterly'>(initialTab);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [periodInput, setPeriodInput] = useState('2026-11');
  const [quarterInput, setQuarterInput] = useState('2026-Q4');
  const [adjModal, setAdjModal] = useState<number | null>(null);
  const [adjForm, setAdjForm] = useState({ user_id: 0, amount: '', reason: '' });
  const [err, setErr] = useState('');

  const { data: myData } = useQuery({
    queryKey: ['commissions', 'my'],
    queryFn: () => apiFetch<any>('/api/commissions/my'),
    enabled: showMyTab,
  });

  const { data: batchData } = useQuery({
    queryKey: ['commissions', 'batches', tab],
    queryFn: () => apiFetch<{ items: CommissionBatch[] }>(`/api/commissions/batches?batch_type=${tab}`),
    enabled: canViewAll && tab !== 'my',
  });

  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  const tabItems = useMemo<TabOption<'my' | 'member_monthly' | 'leader_quarterly'>[]>(() => {
    const list: TabOption<'my' | 'member_monthly' | 'leader_quarterly'>[] = [];
    if (showMyTab) {
      list.push({ key: 'my', label: '我的提成' });
    }
    if (canViewAll) {
      list.push({ key: 'member_monthly', label: '组员月度提成单（每月 10 日）' });
      list.push({ key: 'leader_quarterly', label: '组长季度提成单（每季首月 10 日）' });
    }
    return list;
  }, [showMyTab, canViewAll]);

  // Filter eligible users for manual adjustments (sales for monthly, leader for quarterly)
  const adjEligibleUsers = useMemo(() => {
    const targetRole = tab === 'leader_quarterly' ? 'leader' : 'sales';
    return (meta?.users || []).filter((u: any) => u.roles?.includes(targetRole));
  }, [meta?.users, tab]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['commissions'] });
  };

  const generateBatch = async (batchType: string, periodKey: string) => {
    setErr('');
    try {
      await apiFetch('/api/commissions/batches/generate', {
        method: 'POST',
        body: JSON.stringify({ batch_type: batchType, period_key: periodKey }),
      });
      await refresh();
    } catch (ex: any) {
      setErr(ex?.message || '生成失败');
    }
  };

  const payAll = async (batchId: number) => {
    setErr('');
    try {
      await apiFetch(`/api/commissions/batches/${batchId}/pay-all`, {
        method: 'POST',
        body: JSON.stringify({ payout_date: new Date().toISOString().slice(0, 10), payout_remark: '批量确认发放' }),
      });
      await refresh();
    } catch (ex: any) {
      setErr(ex?.message || '发放失败');
    }
  };

  const payItem = async (itemId: number) => {
    setErr('');
    try {
      await apiFetch(`/api/commissions/items/${itemId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ payout_date: new Date().toISOString().slice(0, 10), payout_remark: '确认发放' }),
      });
      await refresh();
    } catch (ex: any) {
      setErr(ex?.message || '发放失败');
    }
  };

  // V2 Rule #8: Group batch items by department with per-group subtotals
  const groupBatchItems = (items: CommissionItem[]) => {
    const filtered = items.filter((it) => {
      if (deptFilter === 'all') return true;
      const did = it.user?.department_id ?? it.project?.department_id ?? 0;
      return String(did) === deptFilter;
    });

    const groups = new Map<string, { deptName: string; items: CommissionItem[]; subtotal: number }>();
    for (const it of filtered) {
      const deptName = it.user?.department?.name || it.project?.department?.name || '未分组';
      if (!groups.has(deptName)) {
        groups.set(deptName, { deptName, items: [], subtotal: 0 });
      }
      const g = groups.get(deptName)!;
      g.items.push(it);
      g.subtotal += Number(it.amount || 0);
    }
    return Array.from(groups.values());
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
          提成结算
        </h1>
        {canViewAll && (
          <div className="flex items-center gap-2">
            <a href="/api/excel/export/commissions_monthly" className="btn-ghost">
              <Download size={14} strokeWidth={1.5} />
              <span>导出月度组员表</span>
            </a>
            <a href="/api/excel/export/commissions_quarterly" className="btn-ghost">
              <Download size={14} strokeWidth={1.5} />
              <span>导出季度组长表</span>
            </a>
          </div>
        )}
      </div>

      {/* Style 4A Sliding Segmented Tabs + Group Filter (V2 Rules #8 & #9) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs value={tab} onChange={setTab} items={tabItems} />

        {canViewAll && tab !== 'my' && (
          <div className="w-48">
            <CustomSelect
              size="sm"
              value={deptFilter}
              searchable={false}
              onChange={setDeptFilter}
              options={[
                { value: 'all', label: '全部业务小组' },
                ...(meta?.departments || []).map((d: any) => ({
                  value: String(d.id),
                  label: d.name,
                })),
              ]}
            />
          </div>
        )}
      </div>

      {err && (
        <div className="px-4 py-2.5 rounded-[10px] text-xs" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
          {err}
        </div>
      )}

      {/* Tab: My Commissions (only for sales / leader) */}
      {showMyTab && tab === 'my' && myData && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="surface-card p-5">
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>累计已发放提成</div>
              <div className="mt-2"><MoneyDisplay value={myData.paid_total} size="lg" color="var(--c-pos)" /></div>
            </div>
            <div className="surface-card p-5">
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>已出账待发放</div>
              <div className="mt-2"><MoneyDisplay value={myData.unpaid_total} size="lg" color="var(--c-primary)" /></div>
            </div>
            <div className="surface-card p-5">
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>已完结待出单（已锁数）</div>
              <div className="mt-2"><MoneyDisplay value={myData.locked_unbatched} size="lg" /></div>
            </div>
            <div className="surface-card p-5">
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>执行中项目预估提成</div>
              <div className="mt-2"><MoneyDisplay value={myData.estimated_total} size="lg" color="var(--c-text-2)" /></div>
            </div>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 border-b text-sm font-medium" style={{ borderColor: 'var(--c-hairline)' }}>
              已入账提成明细
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">结算周期</th>
                    <th scope="col">项目</th>
                    <th scope="col">类型</th>
                    <th scope="col" style={{ textAlign: 'right' }}>基数利润</th>
                    <th scope="col" style={{ textAlign: 'right' }}>比例</th>
                    <th scope="col" style={{ textAlign: 'right' }}>应发提成</th>
                    <th scope="col">状态</th>
                    <th scope="col">发放日期</th>
                  </tr>
                </thead>
                <tbody>
                  {(myData.settled_items || []).length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-8 text-xs" style={{ color: 'var(--c-text-3)' }}>暂无已入账提成记录</td></tr>
                  ) : (
                    myData.settled_items.map((it: any) => (
                      <tr key={it.id}>
                        <td className="num font-medium">{it.period_key}</td>
                        <td>{it.project?.name || it.reason}</td>
                        <td>{it.item_type === 'manual_adjustment' ? '手工调整' : '项目计提'}</td>
                        <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(it.base_profit)}</td>
                        <td className="num" style={{ textAlign: 'right' }}>{fmtPercent(it.rate, true)}</td>
                        <td className="num font-medium" style={{ textAlign: 'right', color: 'var(--c-pos)' }}>{fmtMoney(it.amount)}</td>
                        <td><StatusPill label={it.payout_status === 'paid' ? '已发放' : '待发放'} tone={it.payout_status === 'paid' ? 'pos' : 'warn'} /></td>
                        <td className="num text-xs" style={{ color: 'var(--c-text-2)' }}>{fmtDate(it.payout_date)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 border-b text-sm font-medium" style={{ borderColor: 'var(--c-hairline)' }}>
              执行中项目实时试算（完结后进入结算）
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">项目编号 / 名称</th>
                    <th scope="col">角色</th>
                    <th scope="col" style={{ textAlign: 'right' }}>当前基数利润</th>
                    <th scope="col" style={{ textAlign: 'right' }}>当前比例</th>
                    <th scope="col" style={{ textAlign: 'right' }}>预估提成</th>
                  </tr>
                </thead>
                <tbody>
                  {(myData.estimated_items || []).length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-8 text-xs" style={{ color: 'var(--c-text-3)' }}>暂无执行中项目</td></tr>
                  ) : (
                    myData.estimated_items.map((it: any, idx: number) => (
                      <tr key={idx}>
                        <td>
                          <div className="font-medium">{it.project_name}</div>
                          <div className="text-[11px] mono" style={{ color: 'var(--c-text-3)' }}>{it.project_code}</div>
                        </td>
                        <td>{it.role === 'leader' ? '业务组长（净利润）' : '参与组员（总利润）'}</td>
                        <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(it.base_profit)}</td>
                        <td className="num" style={{ textAlign: 'right' }}>{fmtPercent(it.rate, true)}</td>
                        <td className="num font-medium" style={{ textAlign: 'right' }}>{fmtMoney(it.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Monthly or Quarterly Batches (Grouped by Department — V2 Rule #8) */}
      {tab !== 'my' && canViewAll && (
        <div className="space-y-4">
          {canManage && (
            <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span style={{ color: 'var(--c-text-2)' }}>
                  {tab === 'member_monthly' ? '归属完结月份（YYYY-MM）：' : '归属完结季度（YYYY-Q1~Q4）：'}
                </span>
                <input
                  className="field-input w-36 num"
                  value={tab === 'member_monthly' ? periodInput : quarterInput}
                  onChange={(e) =>
                    tab === 'member_monthly' ? setPeriodInput(e.target.value) : setQuarterInput(e.target.value)
                  }
                />
                <button
                  type="button"
                  onClick={() => generateBatch(tab, tab === 'member_monthly' ? periodInput : quarterInput)}
                  className="btn-primary"
                >
                  <RefreshCw size={14} strokeWidth={1.5} />
                  <span>生成 / 刷新提成单</span>
                </button>
              </div>
              <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>
                按业务小组汇总展示，仅拉取周期内「已完成」项目锁定快照，不覆盖已发放条目。
              </span>
            </div>
          )}

          {(batchData?.items || []).length === 0 ? (
            <div className="surface-card p-10 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
              尚未生成该类型提成单，可在上方选择周期点击「生成 / 刷新提成单」。
            </div>
          ) : (
            (batchData?.items || []).map((b) => {
              const grouped = groupBatchItems(b.items || []);
              return (
                <div key={b.id} className="surface-card overflow-hidden">
                  <div
                    className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b"
                    style={{ borderColor: 'var(--c-hairline)' }}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-semibold text-sm num">{b.period_key}</span>
                      <span className="text-xs mono" style={{ color: 'var(--c-text-3)' }}>{b.batch_no}</span>
                      <StatusPill
                        label={b.status === 'paid' ? '已全部发放' : b.status === 'partial_paid' ? '部分已发放' : '待核对发放'}
                        tone={b.status === 'paid' ? 'pos' : b.status === 'partial_paid' ? 'primary' : 'warn'}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs num" style={{ color: 'var(--c-text-2)' }}>
                        批次应发合计 <strong style={{ color: 'var(--c-text)' }}>{fmtMoney(b.total_amount)}</strong>
                      </span>
                      {canManage && b.status !== 'paid' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjForm({ user_id: adjEligibleUsers[0]?.id || 0, amount: '', reason: '' });
                              setAdjModal(b.id);
                            }}
                            className="btn-ghost text-xs py-1.5"
                          >
                            <Plus size={14} strokeWidth={1.5} />
                            <span>补扣调整</span>
                          </button>
                          <button type="button" onClick={() => payAll(b.id)} className="btn-primary text-xs py-1.5">
                            <CheckCircle2 size={14} strokeWidth={1.5} />
                            <span>整批标记已发放</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">员工</th>
                          <th scope="col">关联项目 / 原因</th>
                          <th scope="col">类型</th>
                          <th scope="col" style={{ textAlign: 'right' }}>基数利润</th>
                          <th scope="col" style={{ textAlign: 'right' }}>比例</th>
                          <th scope="col" style={{ textAlign: 'right' }}>应发提成</th>
                          <th scope="col">发放状态</th>
                          {canManage && <th scope="col" style={{ textAlign: 'right' }}>操作</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {grouped.length === 0 ? (
                          <tr>
                            <td colSpan={canManage ? 8 : 7} className="text-center py-6 text-xs" style={{ color: 'var(--c-text-3)' }}>
                              当前小组筛选下无提成记录
                            </td>
                          </tr>
                        ) : (
                          grouped.map((g) => (
                            <React.Fragment key={g.deptName}>
                              <tr>
                                <td
                                  colSpan={canManage ? 8 : 7}
                                  className="py-2 px-4 text-xs font-semibold"
                                  style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                                >
                                  <div className="flex items-center justify-between">
                                    <span>
                                      {g.deptName}（{g.items.length} 条）
                                    </span>
                                    <span className="num" style={{ color: 'var(--c-text)' }}>
                                      小组小计：{fmtMoney(g.subtotal)}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                              {g.items.map((it) => (
                                <tr key={it.id}>
                                  <td className="font-medium">{it.user?.real_name}</td>
                                  <td>
                                    <div>{it.project?.name || it.reason}</div>
                                    {it.project && (
                                      <div className="text-[11px] mono" style={{ color: 'var(--c-text-3)' }}>
                                        {it.project.project_code}
                                      </div>
                                    )}
                                  </td>
                                  <td>{it.item_type === 'manual_adjustment' ? '手工补扣' : '项目自动计提'}</td>
                                  <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(it.base_profit)}</td>
                                  <td className="num" style={{ textAlign: 'right' }}>
                                    {it.item_type === 'manual_adjustment' ? '—' : fmtPercent(it.rate, true)}
                                  </td>
                                  <td className="num font-medium" style={{ textAlign: 'right' }}>{fmtMoney(it.amount)}</td>
                                  <td>
                                    <StatusPill
                                      label={it.payout_status === 'paid' ? `已发 ${fmtDate(it.payout_date)}` : '待发放'}
                                      tone={it.payout_status === 'paid' ? 'pos' : 'warn'}
                                    />
                                  </td>
                                  {canManage && (
                                    <td style={{ textAlign: 'right' }}>
                                      {it.payout_status !== 'paid' && (
                                        <div className="inline-flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => payItem(it.id)}
                                            className="text-xs cursor-pointer"
                                            style={{ color: 'var(--c-primary)' }}
                                          >
                                            标记发放
                                          </button>
                                          {it.item_type === 'manual_adjustment' && (
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                await apiFetch(`/api/commissions/items/${it.id}`, { method: 'DELETE' });
                                                await refresh();
                                              }}
                                              className="cursor-pointer"
                                              style={{ color: 'var(--c-text-3)' }}
                                            >
                                              <Trash2 size={14} strokeWidth={1.5} />
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </React.Fragment>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Manual Adjustment Modal */}
      <Modal open={adjModal !== null} title="新增提成手工补发 / 扣减项" onClose={() => setAdjModal(null)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!adjModal) return;
            await apiFetch(`/api/commissions/batches/${adjModal}/adjustments`, {
              method: 'POST',
              body: JSON.stringify({ ...adjForm, user_id: Number(adjForm.user_id) }),
            });
            setAdjModal(null);
            await refresh();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>
              选择{tab === 'leader_quarterly' ? '业务组长' : '业务组员'} *
            </label>
            <CustomSelect
              value={String(adjForm.user_id)}
              onChange={(v) => setAdjForm({ ...adjForm, user_id: Number(v) })}
              options={adjEligibleUsers.map((u: any) => ({
                value: String(u.id),
                label: u.real_name,
                description: u.department?.name || '未分组',
              }))}
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>补发 / 扣减金额（正为补发，负为扣减）*</label>
            <input required type="number" step="0.01" className="field-input num" value={adjForm.amount} onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>调整原因 *</label>
            <textarea required rows={2} className="field-input" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjModal(null)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存调整项</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
