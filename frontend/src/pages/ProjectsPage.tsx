import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Download, Trash2 } from 'lucide-react';
import { apiFetch, fmtMoney, fmtPercent, fmtDate } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Project, DocLink, FileItem } from '../types';
import { Modal, StatusPill, RECEIPT_STATUS_META, FileUploader, DocLinksEditor } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { DatePicker } from '../components/DatePicker';
import { MultiSelect } from '../components/MultiSelect';
import { SegmentedTabs } from '../components/SegmentedTabs';

interface InlineAccountDraft {
  supplier_name: string;
  channel_id: number;
  bank_name: string;
  bank_account_no: string;
  payee_name: string;
  account_info: string;
  save_to_library: boolean;
}

const isCorporateChannel = (name?: string) => Boolean(name && name.includes('对公'));

export const ProjectsPage: React.FC = () => {
  const { hasRole, user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [kw, setKw] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'active' | 'completed' | 'loss'>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const queryParams = new URLSearchParams();
  if (kw.trim()) queryParams.set('q', kw.trim());
  if (filterTab === 'active' || filterTab === 'completed') queryParams.set('status', filterTab);
  if (filterTab === 'loss') queryParams.set('loss_only', '1');

  const { data, isLoading } = useQuery({
    queryKey: ['projects', kw, filterTab],
    queryFn: () => apiFetch<{ items: Project[]; summary: any }>(`/api/projects?${queryParams.toString()}`),
  });

  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  // V2 Rule #1: Project owner MUST be `leader`, participating members MUST be `sales`
  const leaders = useMemo(
    () => (meta?.users || []).filter((u: any) => u.roles?.includes('leader')),
    [meta?.users]
  );
  const salesUsersAll = useMemo(
    () => (meta?.users || []).filter((u: any) => u.roles?.includes('sales')),
    [meta?.users]
  );

  // Create Project Form State
  const [form, setForm] = useState({
    name: '',
    department_id: user?.department_id || 0,
    owner_id: 0,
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
  const [accounts, setAccounts] = useState<InlineAccountDraft[]>([]);
  const [formErr, setFormErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const openCreateModal = () => {
    setFormErr('');
    const defaultOwner =
      leaders.find((l: any) => l.id === user?.id)?.id || leaders[0]?.id || 0;
    const ownerObj = leaders.find((l: any) => l.id === defaultOwner);
    setForm({
      name: '',
      department_id: ownerObj?.department_id || user?.department_id || 0,
      owner_id: defaultOwner,
      member_ids: [],
      customer_id: 0,
      new_customer_name: '',
      new_customer_company: '',
      group_chat_name: '',
      project_date: new Date().toISOString().slice(0, 10),
      initial_quote: '0.00',
      remark: '',
    });
    setCreateNewCust(false);
    setAttachments([]);
    setDocLinks([]);
    setAccounts([]);
    setCreateOpen(true);
  };

  const salesUsers = useMemo(
    () => salesUsersAll.filter((u: any) => u.id !== Number(form.owner_id)),
    [salesUsersAll, form.owner_id]
  );

  const channelMap = useMemo(() => {
    const m = new Map<number, any>();
    (meta?.channels || []).forEach((ch: any) => m.set(ch.id, ch));
    return m;
  }, [meta?.channels]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    if (!form.owner_id) {
      setFormErr('请选择一位业务组长作为项目负责人');
      return;
    }
    if (!createNewCust && !form.customer_id) {
      setFormErr('请选择客户或切换为快速新建客户');
      return;
    }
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

  const items = data?.items || [];
  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <div className="surface-card overflow-hidden">
        {/* Unified Card Toolbar: Segmented Tabs (Left) + Search & Actions (Right) */}
        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b"
          style={{ borderColor: 'var(--c-hairline)' }}
        >
          <SegmentedTabs
            value={filterTab}
            onChange={setFilterTab}
            items={[
              { key: 'all', label: '全部' },
              { key: 'active', label: '执行中' },
              { key: 'completed', label: '已完成' },
              { key: 'loss', label: '亏损项目', tone: 'neg' },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-[10px]"
              style={{ background: 'var(--c-surface)', boxShadow: '0 0 0 1px var(--c-hairline-strong)' }}
            >
              <Search size={14} strokeWidth={1.5} style={{ color: 'var(--c-text-3)' }} />
              <input
                type="text"
                placeholder="搜索编号、项目、客户或群名"
                className="text-[13px] bg-transparent outline-none w-44 sm:w-52"
                style={{ color: 'var(--c-text)' }}
                value={kw}
                onChange={(e) => setKw(e.target.value)}
              />
            </div>
            <a href="/api/excel/export/projects" className="btn-ghost">
              <Download size={14} strokeWidth={1.5} />
              <span>导出 Excel</span>
            </a>
            {hasRole('leader', 'boss') && (
              <button type="button" onClick={openCreateModal} className="btn-primary">
                <Plus size={14} strokeWidth={1.75} />
                <span>新建项目</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Aggregate Strip */}
        {summary && (
          <div
            className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b text-xs num"
            style={{ background: 'var(--c-sidebar)', borderColor: 'var(--c-hairline)', color: 'var(--c-text-3)' }}
          >
            <span>
              当前列表共 <strong style={{ color: 'var(--c-text)' }}>{summary.count}</strong> 个项目
            </span>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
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
          </div>
        )}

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
              <DatePicker
                value={form.project_date}
                onChange={(v) => setForm({ ...form, project_date: v })}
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
              <CustomSelect
                value={String(form.department_id)}
                onChange={(v) => setForm({ ...form, department_id: Number(v) })}
                searchable={false}
                options={[
                  { value: '0', label: '自动匹配负责人所在小组' },
                  ...(meta?.departments || []).map((d: any) => ({
                    value: String(d.id),
                    label: d.name,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--c-text-2)' }}>
                负责人（仅限业务组长）*
              </label>
              <CustomSelect
                value={String(form.owner_id)}
                placeholder="请选择业务组长"
                onChange={(v) => {
                  const oid = Number(v);
                  const chosen = leaders.find((l: any) => l.id === oid);
                  setForm((prev) => ({
                    ...prev,
                    owner_id: oid,
                    department_id: chosen?.department_id || prev.department_id,
                    member_ids: prev.member_ids.filter((id) => id !== oid),
                  }));
                }}
                options={leaders.map((u: any) => ({
                  value: String(u.id),
                  label: u.real_name,
                  description: u.department?.name ? `${u.department.name} · 业务组长` : '业务组长',
                }))}
              />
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
                <CustomSelect
                  value={form.customer_id ? String(form.customer_id) : ''}
                  placeholder="请选择客户"
                  searchable
                  searchPlaceholder="搜索客户简称或公司名..."
                  onChange={(v) => setForm({ ...form, customer_id: Number(v) })}
                  options={(meta?.customers || []).map((c: any) => ({
                    value: String(c.id),
                    label: c.name,
                    description: c.company_name || undefined,
                  }))}
                />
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
                参与业务员（仅限组员，可多选，用于组员提成计提）
              </label>
              <MultiSelect
                values={form.member_ids.map(String)}
                onChange={(vals) => setForm({ ...form, member_ids: vals.map(Number) })}
                placeholder="点击选择参与该项目的组员"
                emptyText="暂无可选组员"
                options={salesUsers.map((u: any) => ({
                  value: String(u.id),
                  label: u.real_name,
                  sublabel: u.department?.name || '未分组',
                }))}
              />
            </div>

            {/* Optional Initial Payment Accounts (V2 Rule #3: Corporate requires 3 bank fields) */}
            <div className="sm:col-span-2 space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--c-hairline)' }}>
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
                        bank_name: '',
                        bank_account_no: '',
                        payee_name: '',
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
              {accounts.map((acc, idx) => {
                const ch = channelMap.get(acc.channel_id);
                const isCorp = isCorporateChannel(ch?.name);
                return (
                  <div
                    key={idx}
                    className="p-3 rounded-[12px] space-y-2.5"
                    style={{ background: 'var(--c-elevated)' }}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        className="field-input sm:col-span-6"
                        placeholder="供应商 / 收款方名称 *"
                        value={acc.supplier_name}
                        onChange={(e) => {
                          const next = [...accounts];
                          next[idx].supplier_name = e.target.value;
                          setAccounts(next);
                        }}
                      />
                      <div className="sm:col-span-5">
                        <CustomSelect
                          value={String(acc.channel_id)}
                          searchable={false}
                          onChange={(v) => {
                            const next = [...accounts];
                            next[idx].channel_id = Number(v);
                            setAccounts(next);
                          }}
                          options={(meta?.channels || []).map((c: any) => ({
                            value: String(c.id),
                            label: c.name,
                            description:
                              c.is_flex_employment || Number(c.fee_rate) > 0
                                ? `含手续费 ${fmtPercent(c.fee_rate, true)}`
                                : undefined,
                          }))}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setAccounts(accounts.filter((_, i) => i !== idx))}
                        className="icon-btn sm:col-span-1 h-8 w-8 mx-auto"
                        style={{ color: 'var(--c-text-3)' }}
                        aria-label="删除账户"
                      >
                        <Trash2 size={14} strokeWidth={1.5} />
                      </button>
                    </div>

                    {isCorp ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          required
                          className="field-input"
                          placeholder="收款人全称 *"
                          value={acc.payee_name}
                          onChange={(e) => {
                            const next = [...accounts];
                            next[idx].payee_name = e.target.value;
                            setAccounts(next);
                          }}
                        />
                        <input
                          required
                          className="field-input"
                          placeholder="开户行 *"
                          value={acc.bank_name}
                          onChange={(e) => {
                            const next = [...accounts];
                            next[idx].bank_name = e.target.value;
                            setAccounts(next);
                          }}
                        />
                        <input
                          required
                          className="field-input mono"
                          placeholder="银行账号 *"
                          value={acc.bank_account_no}
                          onChange={(e) => {
                            const next = [...accounts];
                            next[idx].bank_account_no = e.target.value;
                            setAccounts(next);
                          }}
                        />
                      </div>
                    ) : (
                      <input
                        className="field-input"
                        placeholder="收款账号或备注信息（文本）"
                        value={acc.account_info}
                        onChange={(e) => {
                          const next = [...accounts];
                          next[idx].account_info = e.target.value;
                          setAccounts(next);
                        }}
                      />
                    )}
                  </div>
                );
              })}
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
