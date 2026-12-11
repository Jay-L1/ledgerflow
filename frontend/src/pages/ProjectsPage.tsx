import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Download, Trash2 } from 'lucide-react';
import { apiFetch, fmtMoney, fmtPercent, fmtDate } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Project, DocLink, FileItem } from '../types';
import { Modal, StatusPill, RECEIPT_STATUS_META, FileUploader, DocLinksEditor } from '../components/UI';

export const ProjectsPage: React.FC = () => {
  const { hasRole, user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [kw, setKw] = useState('');
  const [status, setStatus] = useState('all');
  const [lossOnly, setLossOnly] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const queryParams = new URLSearchParams();
  if (kw.trim()) queryParams.set('q', kw.trim());
  if (status !== 'all') queryParams.set('status', status);
  if (lossOnly) queryParams.set('loss_only', '1');

  const { data, isLoading } = useQuery({
    queryKey: ['projects', kw, status, lossOnly],
    queryFn: () => apiFetch<{ items: Project[]; summary: any }>(`/api/projects?${queryParams.toString()}`),
  });

  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  // Create Project Form State
  const [form, setForm] = useState({
    name: '',
    department_id: user?.department_id || 0,
    owner_id: user?.id || 0,
    member_ids: [] as number[],
    customer_id: 0,
    new_customer_name: '',
    new_customer_company: '',
    group_chat_name: '',
    project_date: new Date().toISOString().slice(0, 10),
    initial_quote: '0.00',
    remark: '',
  });
  const [createNewCust, setCreateNewCust] = useState(false);
  const [attachments, setAttachments] = useState<FileItem[]>([]);
  const [docLinks, setDocLinks] = useState<DocLink[]>([]);
  const [accounts, setAccounts] = useState<
    { supplier_name: string; channel_id: number; account_info: string; save_to_library: boolean }[]
  >([]);
  const [formErr, setFormErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const leaders = (meta?.users || []).filter((u: any) => u.roles?.includes('leader') || u.roles?.includes('boss'));
  const salesUsers = (meta?.users || []).filter((u: any) => u.id !== Number(form.owner_id));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setSubmitting(true);
    try {
      const payload: any = {
        ...form,
        department_id: Number(form.department_id) || undefined,
        owner_id: Number(form.owner_id) || undefined,
        customer_id: createNewCust ? 0 : Number(form.customer_id),
        attachments_json: JSON.stringify(attachments),
        doc_links_json: JSON.stringify(docLinks),
        payment_accounts: accounts.filter((a) => a.supplier_name.trim() && a.channel_id > 0),
      };
      const res = await apiFetch<{ project: Project }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      await qc.invalidateQueries({ queryKey: ['meta', 'options'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
      setCreateOpen(false);
      navigate(`/projects/${res.project.id}`);
    } catch (ex: any) {
      setFormErr(ex?.message || '创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleMember = (uid: number) => {
    setForm((prev) => ({
      ...prev,
      member_ids: prev.member_ids.includes(uid)
        ? prev.member_ids.filter((id) => id !== uid)
        : [...prev.member_ids, uid],
    }));
  };

  const items = data?.items || [];
  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)', letterSpacing: '-0.02em' }}>
          项目台账
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-[10px]"
            style={{ background: 'var(--c-surface)', boxShadow: '0 0 0 1px var(--c-hairline-strong)' }}
          >
            <Search size={15} strokeWidth={1.5} style={{ color: 'var(--c-text-3)' }} />
            <input
              type="text"
              placeholder="搜索编号、项目、客户或群名"
              className="text-[13px] bg-transparent outline-none w-48 sm:w-56"
              style={{ color: 'var(--c-text)' }}
              value={kw}
              onChange={(e) => setKw(e.target.value)}
            />
          </div>
          <a href="/api/excel/export/projects" className="btn-ghost">
            <Download size={15} strokeWidth={1.5} />
            <span>导出 Excel</span>
          </a>
          {hasRole('leader', 'boss') && (
            <button
              type="button"
              onClick={() => {
                setFormErr('');
                setCreateOpen(true);
              }}
              className="btn-primary"
            >
              <Plus size={15} strokeWidth={1.75} />
              <span>新建项目</span>
            </button>
          )}
        </div>
      </div>

      <div className="surface-card overflow-hidden">
        {/* Filter Bar + Aggregate Strip */}
        <div
          className="px-5 py-3 flex flex-wrap items-center justify-between gap-4 border-b"
          style={{ borderColor: 'var(--c-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="项目状态筛选">
            {[
              { id: 'all', label: '全部' },
              { id: 'active', label: '执行中' },
              { id: 'completed', label: '已完成' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={!lossOnly && status === tab.id}
                onClick={() => {
                  setLossOnly(false);
                  setStatus(tab.id);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-full cursor-pointer transition-colors"
                style={{
                  background: !lossOnly && status === tab.id ? 'var(--c-primary-soft)' : 'transparent',
                  color: !lossOnly && status === tab.id ? 'var(--c-primary)' : 'var(--c-text-2)',
                }}
              >
                {tab.label}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={lossOnly}
              onClick={() => {
                setLossOnly(true);
                setStatus('all');
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-full cursor-pointer transition-colors"
              style={{
                background: lossOnly ? 'var(--c-neg-soft)' : 'transparent',
                color: lossOnly ? 'var(--c-neg)' : 'var(--c-text-2)',
              }}
            >
              亏损项目
            </button>
          </div>

          {summary && (
            <div className="flex flex-wrap items-center gap-5 text-xs num" style={{ color: 'var(--c-text-3)' }}>
              <span>
                项目数 <strong style={{ color: 'var(--c-text)' }}>{summary.count}</strong>
              </span>
              <span>
                报价 <strong style={{ color: 'var(--c-text)' }}>{fmtMoney(summary.quote)}</strong>
              </span>
              <span>
                已付成本 <strong style={{ color: 'var(--c-text)' }}>{fmtMoney(summary.paid_cost)}</strong>
              </span>
              <span>
                净利润{' '}
                <strong style={{ color: Number(summary.net_profit) < 0 ? 'var(--c-neg)' : 'var(--c-pos)' }}>
                  {fmtMoney(summary.net_profit)}
                </strong>
              </span>
            </div>
          )}
        </div>

        <div className="data-table-wrap" tabIndex={0} role="region" aria-label="项目成本利润明细表">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">项目</th>
                <th scope="col">客户与小组</th>
                <th scope="col">成员</th>
                <th scope="col">状态</th>
                <th scope="col" style={{ textAlign: 'right' }}>当前报价</th>
                <th scope="col" style={{ textAlign: 'right' }}>已付成本</th>
                <th scope="col" style={{ textAlign: 'right' }}>手续费</th>
                <th scope="col" style={{ textAlign: 'right' }}>总利润</th>
                <th scope="col" style={{ textAlign: 'right' }}>净利润</th>
                <th scope="col">回款进度</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>
                    加载中...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>
                    当前筛选条件下暂无项目
                  </td>
                </tr>
              ) : (
                items.map((p) => {
                  const f = p.financials;
                  const pct = f.receipt_rate ? Math.min(100, Number(f.receipt_rate)) : 0;
                  const rMeta = RECEIPT_STATUS_META[f.receipt_status] || RECEIPT_STATUS_META.unpaid;
                  const memNames = (p.members || []).map((m) => m.user?.real_name).filter(Boolean).join('、') || '—';
                  return (
                    <tr
                      key={p.id}
                      onClick={() => navigate(`/projects/${p.id}`)}
                      className="cursor-pointer"
                    >
                      <td>
                        <div className="font-medium" style={{ color: 'var(--c-text)' }}>
                          {p.name}
                        </div>
                        <div className="text-[11px] mono mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {p.project_code} · {fmtDate(p.project_date)}
                        </div>
                      </td>
                      <td>
                        <div>{p.customer?.name || '—'}</div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {p.department?.name || '—'}
                        </div>
                      </td>
                      <td>
                        <div>{p.owner?.real_name || '—'}</div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {memNames}
                        </div>
                      </td>
                      <td>
                        {p.status === 'completed' ? (
                          <StatusPill label="已完成" tone="pos" />
                        ) : (
                          <StatusPill label="执行中" tone="primary" />
                        )}
                      </td>
                      <td className="num font-medium" style={{ textAlign: 'right' }}>
                        {fmtMoney(f.quote)}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        <div>{fmtMoney(f.paid_cost)}</div>
                        {Number(f.pending_cost) > 0 && (
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--c-warn)' }}>
                            在途 {fmtMoney(f.pending_cost)}
                          </div>
                        )}
                      </td>
                      <td className="num" style={{ textAlign: 'right', color: 'var(--c-text-2)' }}>
                        {fmtMoney(f.flex_fee_total)}
                      </td>
                      <td
                        className="num font-medium"
                        style={{
                          textAlign: 'right',
                          color: Number(f.gross_profit) < 0 ? 'var(--c-neg)' : 'var(--c-pos)',
                        }}
                      >
                        <div>{fmtMoney(f.gross_profit)}</div>
                        <div className="text-[11px] font-normal mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {fmtPercent(f.gross_margin_rate)}
                        </div>
                      </td>
                      <td
                        className="num font-medium"
                        style={{
                          textAlign: 'right',
                          color: Number(f.net_profit) < 0 ? 'var(--c-neg)' : 'var(--c-text)',
                        }}
                      >
                        <div>{fmtMoney(f.net_profit)}</div>
                        <div className="text-[11px] font-normal mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {fmtPercent(f.net_margin_rate)}
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="w-14 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--c-elevated)' }}>
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                background: f.receipt_status === 'full' ? 'var(--c-pos)' : 'var(--c-primary)',
                              }}
                            />
                          </div>
                          <span className="text-xs num" style={{ color: 'var(--c-text-2)' }}>
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                          {rMeta.label}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Project Modal */}
      <Modal open={createOpen} title="新建项目" onClose={() => setCreateOpen(false)} widthClass="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="px-3 py-2 rounded-[10px] text-xs" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}>
            项目编号由系统自动生成（格式：年月日 + 8 位随机字符），创建后不可修改。
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                项目名称 *
              </label>
              <input
                required
                className="field-input"
                placeholder="例如：《迷墙》第三期视频号征稿"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                立项日期 *
              </label>
              <input
                type="date"
                required
                className="field-input num"
                value={form.project_date}
                onChange={(e) => setForm({ ...form, project_date: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                初始报价（元，未定可填 0.00）*
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                className="field-input num"
                value={form.initial_quote}
                onChange={(e) => setForm({ ...form, initial_quote: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                所属小组 *
              </label>
              <select
                className="field-input"
                value={form.department_id}
                onChange={(e) => setForm({ ...form, department_id: Number(e.target.value) })}
              >
                <option value={0}>自动匹配负责人所在小组</option>
                {(meta?.departments || []).map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                负责人（业务组长）*
              </label>
              <select
                className="field-input"
                value={form.owner_id}
                onChange={(e) => {
                  const oid = Number(e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    owner_id: oid,
                    member_ids: prev.member_ids.filter((id) => id !== oid),
                  }));
                }}
              >
                {leaders.map((u: any) => (
                  <option key={u.id} value={u.id}>
                    {u.real_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                  客户 *
                </label>
                <button
                  type="button"
                  onClick={() => setCreateNewCust((v) => !v)}
                  className="text-xs cursor-pointer"
                  style={{ color: 'var(--c-primary)' }}
                >
                  {createNewCust ? '从已有客户库选择' : '+ 快速新建客户'}
                </button>
              </div>
              {createNewCust ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    className="field-input"
                    placeholder="客户简称（必填，唯一）"
                    value={form.new_customer_name}
                    onChange={(e) => setForm({ ...form, new_customer_name: e.target.value })}
                  />
                  <input
                    className="field-input"
                    placeholder="客户公司全称（选填）"
                    value={form.new_customer_company}
                    onChange={(e) => setForm({ ...form, new_customer_company: e.target.value })}
                  />
                </div>
              ) : (
                <select
                  required
                  className="field-input"
                  value={form.customer_id}
                  onChange={(e) => setForm({ ...form, customer_id: Number(e.target.value) })}
                >
                  <option value={0}>请选择客户</option>
                  {(meta?.customers || []).map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.company_name ? `（${c.company_name}）` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                对接群名称
              </label>
              <input
                className="field-input"
                placeholder="例如：慎才思*合屹"
                value={form.group_chat_name}
                onChange={(e) => setForm({ ...form, group_chat_name: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                项目备注
              </label>
              <input
                className="field-input"
                placeholder="选填"
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                参与业务员（可多选，用于组员提成计提）
              </label>
              <div className="flex flex-wrap gap-1.5">
                {salesUsers.map((u: any) => {
                  const selected = form.member_ids.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleMember(u.id)}
                      className="px-2.5 py-1 rounded-[8px] text-xs cursor-pointer transition-colors"
                      style={{
                        background: selected ? 'var(--c-primary-soft)' : 'var(--c-elevated)',
                        color: selected ? 'var(--c-primary)' : 'var(--c-text-2)',
                      }}
                    >
                      {u.real_name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Initial Payment Accounts */}
            <div className="sm:col-span-2 space-y-2 pt-2 border-t" style={{ borderColor: 'var(--c-hairline)' }}>
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                  项目付款账户（可选，可立项后随时维护）
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setAccounts((prev) => [
                      ...prev,
                      {
                        supplier_name: '',
                        channel_id: meta?.channels?.[0]?.id || 1,
                        account_info: '',
                        save_to_library: false,
                      },
                    ])
                  }
                  className="text-xs cursor-pointer"
                  style={{ color: 'var(--c-primary)' }}
                >
                  + 添加付款账户
                </button>
              </div>
              {accounts.map((acc, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[10px] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                  style={{ background: 'var(--c-elevated)' }}
                >
                  <input
                    className="field-input sm:col-span-4"
                    placeholder="供应商/收款方"
                    value={acc.supplier_name}
                    onChange={(e) => {
                      const next = [...accounts];
                      next[idx].supplier_name = e.target.value;
                      setAccounts(next);
                    }}
                  />
                  <select
                    className="field-input sm:col-span-3"
                    value={acc.channel_id}
                    onChange={(e) => {
                      const next = [...accounts];
                      next[idx].channel_id = Number(e.target.value);
                      setAccounts(next);
                    }}
                  >
                    {(meta?.channels || []).map((ch: any) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className="field-input sm:col-span-4"
                    placeholder="账号/开户行/备注"
                    value={acc.account_info}
                    onChange={(e) => {
                      const next = [...accounts];
                      next[idx].account_info = e.target.value;
                      setAccounts(next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setAccounts(accounts.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 flex justify-center cursor-pointer"
                    style={{ color: 'var(--c-text-3)' }}
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label className="block text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                项目相关在线文档与附件
              </label>
              <DocLinksEditor links={docLinks} onChange={setDocLinks} />
              <FileUploader files={attachments} onChange={setAttachments} label="上传项目附件" />
            </div>
          </div>

          {formErr && (
            <div className="text-xs px-3 py-2 rounded-[8px]" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
              {formErr}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-ghost">
              取消
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? '创建中...' : '确认立项'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
