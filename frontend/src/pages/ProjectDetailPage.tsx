import React, { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Lock,
  Unlock,
  Plus,
  ExternalLink,
  Paperclip,
  CheckCircle2,
  Trash2,
  Eye,
} from 'lucide-react';
import { apiFetch, fmtMoney, fmtPercent, fmtDate, parseJSON } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { DocLink, FileItem, PaymentRequest, ProjectPaymentAccount, ProjectReceipt } from '../types';
import {
  Modal,
  MoneyDisplay,
  StatusPill,
  FileUploader,
  PAYMENT_STATUS_META,
  RECEIPT_STATUS_META,
} from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { DatePicker } from '../components/DatePicker';
import { MultiSelect } from '../components/MultiSelect';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { PaymentVoucherModal } from '../components/PaymentVoucherModal';
import { ReceiptDetailModal } from '../components/ReceiptDetailModal';

const isCorporateChannel = (name?: string) => Boolean(name && name.includes('对公'));

export const ProjectDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hasRole, user } = useAuth();

  const [tab, setTab] = useState<'overview' | 'accounts' | 'payments' | 'adjustments' | 'receipts' | 'hr'>('overview');
  const [inspectPayment, setInspectPayment] = useState<PaymentRequest | null>(null);
  const [inspectReceipt, setInspectReceipt] = useState<ProjectReceipt | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['project', id],
    queryFn: () => apiFetch<any>(`/api/projects/${id}`),
  });

  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['project', id] });
    await qc.invalidateQueries({ queryKey: ['projects'] });
    await qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  // Modals State
  const [quoteModal, setQuoteModal] = useState(false);
  const [quoteForm, setQuoteForm] = useState({ new_quote: '', reason: '' });

  const [accModal, setAccModal] = useState(false);
  const [accForm, setAccForm] = useState({
    supplier_id: 0,
    supplier_name: '',
    channel_id: 0,
    bank_name: '',
    bank_account_no: '',
    payee_name: '',
    account_info: '',
    remark: '',
    save_to_library: false,
  });

  const [payModal, setPayModal] = useState(false);
  const [payForm, setPayForm] = useState({
    payment_account_id: 0,
    purpose: '',
    amount: '',
    remark: '',
    submit_immediately: true,
  });
  const [payFiles, setPayFiles] = useState<FileItem[]>([]);
  const [quickAccOpen, setQuickAccOpen] = useState(false);
  const [quickAccSaving, setQuickAccSaving] = useState(false);
  const [quickAccErr, setQuickAccErr] = useState('');
  const [quickAccForm, setQuickAccForm] = useState({
    supplier_id: 0,
    supplier_name: '',
    channel_id: 0,
    payee_name: '',
    bank_name: '',
    bank_account_no: '',
    account_info: '',
    save_to_library: true,
  });

  const [feeModal, setFeeModal] = useState(false);
  const [feeForm, setFeeForm] = useState({
    amount: '',
    occurred_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const [receiptModal, setReceiptModal] = useState(false);
  const [receiptForm, setReceiptForm] = useState({
    amount: '',
    received_at: new Date().toISOString().slice(0, 10),
    receipt_method: '对公转账',
    invoice_status: 'unbilled',
    invoice_no: '',
    remark: '',
  });
  const [receiptFiles, setReceiptFiles] = useState<FileItem[]>([]);

  const [hrModal, setHrModal] = useState(false);
  const [hrForm, setHrForm] = useState({
    member_name: '',
    role_desc: '',
    amount: '',
    is_lump_sum: false,
    remark: '',
  });

  const [completeModal, setCompleteModal] = useState(false);
  const [completeForm, setCompleteForm] = useState({ unpaid_complete_reason: '', confirm_zero_quote: false });

  const [reopenModal, setReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const [editModal, setEditModal] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    owner_id: 0,
    remark: '',
    member_ids: [] as number[],
  });

  const [actionErr, setActionErr] = useState('');

  const leaders = useMemo(
    () => (meta?.users || []).filter((u: any) => u.roles?.includes('leader')),
    [meta?.users]
  );
  const salesUsersAll = useMemo(
    () => (meta?.users || []).filter((u: any) => u.roles?.includes('sales')),
    [meta?.users]
  );

  const selectedAccChannel = useMemo(
    () => (meta?.channels || []).find((c: any) => c.id === accForm.channel_id),
    [meta?.channels, accForm.channel_id]
  );
  const isAccCorporate = isCorporateChannel(selectedAccChannel?.name);

  if (isLoading) {
    return <div className="surface-card p-8 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>加载项目详情...</div>;
  }
  if (error || !data?.project) {
    return (
      <div className="surface-card p-8 text-center space-y-3">
        <div className="text-sm" style={{ color: 'var(--c-neg)' }}>
          {(error as any)?.message || '无法加载该项目'}
        </div>
        <button type="button" onClick={() => navigate('/projects')} className="btn-ghost">
          返回项目台账
        </button>
      </div>
    );
  }

  const proj = data.project;
  const fin = data.financials;
  const isLocked = proj.status === 'completed';
  const canManage =
    !isLocked &&
    (hasRole('boss') ||
      (hasRole('leader') && (proj.owner_id === user?.id || proj.department_id === user?.department_id)));
  const canApplyPayment = !isLocked && hasRole('sales', 'leader', 'boss');
  const activeAccounts: ProjectPaymentAccount[] = (data.payment_accounts || []).filter((a: any) => a.status === 'active');

  const projFiles = parseJSON<FileItem[]>(proj.attachments_json, []);
  const projLinks = parseJSON<DocLink[]>(proj.doc_links_json, []);
  const rMeta = RECEIPT_STATUS_META[fin.receipt_status] || RECEIPT_STATUS_META.unpaid;

  const submitAction = async (fn: () => Promise<any>, onDone: () => void) => {
    setActionErr('');
    try {
      await fn();
      await refresh();
      onDone();
    } catch (ex: any) {
      setActionErr(ex?.message || '操作失败');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/projects')}
              className="icon-btn w-8 h-8"
              style={{ color: 'var(--c-text-2)' }}
              aria-label="返回"
            >
              <ArrowLeft size={16} strokeWidth={1.5} />
            </button>
            <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
              {proj.name}
            </h1>
            {isLocked ? (
              <StatusPill label="已完成 · 快照已锁定" tone="pos" />
            ) : (
              <StatusPill label="执行中" tone="primary" />
            )}
            <StatusPill label={rMeta.label} tone={rMeta.tone} />
          </div>
          <div className="pl-10 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--c-text-3)' }}>
            <span className="mono">{proj.project_code}</span>
            <span>客户：{proj.customer?.name}</span>
            <span>小组：{proj.department?.name}</span>
            <span>负责人：{proj.owner?.real_name}</span>
            <span>立项：{fmtDate(proj.project_date)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canApplyPayment && (
            <button
              type="button"
              onClick={() => {
                setActionErr('');
                setPayForm({
                  payment_account_id: activeAccounts[0]?.id || 0,
                  purpose: '',
                  amount: '',
                  remark: '',
                  submit_immediately: true,
                });
                setPayFiles([]);
                setQuickAccErr('');
                setQuickAccOpen(activeAccounts.length === 0);
                setQuickAccForm({
                  supplier_id: 0,
                  supplier_name: '',
                  channel_id: meta?.channels?.[0]?.id || 0,
                  payee_name: '',
                  bank_name: '',
                  bank_account_no: '',
                  account_info: '',
                  save_to_library: true,
                });
                setPayModal(true);
              }}
              className="btn-primary"
            >
              <Plus size={15} strokeWidth={1.75} />
              <span>发起付款申请</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setActionErr('');
                setQuoteForm({ new_quote: String(proj.current_quote), reason: '' });
                setQuoteModal(true);
              }}
              className="btn-ghost"
            >
              调整报价
            </button>
          )}
          {hasRole('finance', 'boss') && (
            <button
              type="button"
              onClick={() => {
                setActionErr('');
                setReceiptFiles([]);
                setReceiptModal(true);
              }}
              className="btn-ghost"
            >
              登记回款
            </button>
          )}
          {hasRole('hr', 'boss') && !isLocked && (
            <button
              type="button"
              onClick={() => {
                setActionErr('');
                setCompleteForm({ unpaid_complete_reason: '', confirm_zero_quote: false });
                setCompleteModal(true);
              }}
              className="btn-ghost"
              style={{ color: 'var(--c-pos)' }}
            >
              <CheckCircle2 size={15} strokeWidth={1.5} />
              <span>完结项目</span>
            </button>
          )}
          {hasRole('hr', 'boss') && isLocked && (
            <button
              type="button"
              onClick={() => {
                setActionErr('');
                setReopenReason('');
                setReopenModal(true);
              }}
              className="btn-ghost"
            >
              <Unlock size={14} strokeWidth={1.5} />
              <span>反完结</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Financial Overview Strip (6 Core Cards) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: '当前报价', val: fin.quote, sub: `已回款 ${fmtMoney(fin.received_total)}` },
          { label: '已付成本', val: fin.paid_cost, sub: `在途 ${fmtMoney(fin.pending_cost)}` },
          { label: '灵活就业手续费', val: fin.flex_fee_total, sub: `自动 ${fmtMoney(fin.flex_fee_auto)} / 调 ${fmtMoney(fin.flex_fee_adj)}` },
          {
            label: '项目总利润',
            val: fin.gross_profit,
            sub: `毛利率 ${fmtPercent(fin.gross_margin_rate)}`,
            color: Number(fin.gross_profit) < 0 ? 'var(--c-neg)' : 'var(--c-pos)',
          },
          { label: '税费 + 人员成本', val: Number(fin.tax_total) + Number(fin.hr_cost_total), sub: `税 ¥${Number(fin.tax_total).toFixed(0)} · 人 ¥${Number(fin.hr_cost_total).toFixed(0)}` },
          {
            label: '项目净利润',
            val: fin.net_profit,
            sub: `净利率 ${fmtPercent(fin.net_margin_rate)}`,
            color: Number(fin.net_profit) < 0 ? 'var(--c-neg)' : 'var(--c-primary)',
          },
        ].map((c) => (
          <div key={c.label} className="surface-card p-4 flex flex-col justify-between">
            <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>
              {c.label}
            </div>
            <div className="mt-2">
              <MoneyDisplay value={c.val} size="md" color={c.color} />
            </div>
            <div className="text-[11px] num mt-1.5 truncate" style={{ color: 'var(--c-text-3)' }}>
              {c.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Tabs Container (Style 4A Sliding Segmented Tabs) */}
      <div className="surface-card overflow-hidden">
        <div
          className="px-5 py-3 border-b"
          style={{ borderColor: 'var(--c-hairline)' }}
        >
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            items={[
              { key: 'overview', label: '基础与附件' },
              { key: 'accounts', label: '付款账户', count: (data.payment_accounts || []).length },
              { key: 'payments', label: '付款申请', count: (data.payments || []).length },
              { key: 'adjustments', label: '调价与手续费', count: (data.quote_logs || []).length + (data.fee_adjustments || []).length },
              { key: 'receipts', label: '回款记录', count: (data.receipts || []).length },
              { key: 'hr', label: '人员成本与提成' },
            ]}
          />
        </div>

        <div className="p-5">
          {/* Tab 1: Basic Info & Attachments */}
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium" style={{ color: 'var(--c-text)' }}>
                  项目基本信息
                </h2>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionErr('');
                      setEditForm({
                        name: proj.name,
                        owner_id: proj.owner_id,
                        remark: proj.remark || '',
                        member_ids: (proj.members || []).map((m: any) => m.user_id),
                      });
                      setEditModal(true);
                    }}
                    className="btn-ghost text-xs py-1.5"
                  >
                    编辑基础信息
                  </button>
                )}
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <dt style={{ color: 'var(--c-text-3)' }}>系统项目编号（不可改）</dt>
                  <dd className="mono font-medium mt-1 text-[13px]">{proj.project_code}</dd>
                </div>
                <div>
                  <dt style={{ color: 'var(--c-text-3)' }}>客户与公司</dt>
                  <dd className="font-medium mt-1 text-[13px]">
                    {proj.customer?.name}
                    {proj.customer?.company_name ? `（${proj.customer.company_name}）` : ''}
                  </dd>
                </div>
                <div>
                  <dt style={{ color: 'var(--c-text-3)' }}>负责人（业务组长）</dt>
                  <dd className="font-medium mt-1 text-[13px]">{proj.owner?.real_name}</dd>
                </div>
                <div>
                  <dt style={{ color: 'var(--c-text-3)' }}>参与业务员</dt>
                  <dd className="font-medium mt-1 text-[13px]">
                    {(proj.members || []).map((m: any) => m.user?.real_name).filter(Boolean).join('、') || '暂无'}
                  </dd>
                </div>
                <div>
                  <dt style={{ color: 'var(--c-text-3)' }}>备注</dt>
                  <dd className="mt-1 text-[13px]">{proj.remark || '—'}</dd>
                </div>
                {proj.unpaid_complete_reason && (
                  <div className="sm:col-span-3 p-3 rounded-[10px]" style={{ background: 'var(--c-warn-soft)', color: 'var(--c-warn)' }}>
                    未全额回款强行完结说明：{proj.unpaid_complete_reason}
                  </div>
                )}
              </dl>

              <div className="pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ borderColor: 'var(--c-hairline)' }}>
                <div className="space-y-2">
                  <div className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                    在线文档链接
                  </div>
                  {projLinks.length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>暂无文档链接</div>
                  ) : (
                    projLinks.map((l, i) => (
                      <a
                        key={i}
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-2 rounded-[10px] flex items-center gap-2 text-xs hover:underline"
                        style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
                      >
                        <ExternalLink size={13} strokeWidth={1.5} />
                        <span className="truncate">{l.title}</span>
                      </a>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                    项目附件
                  </div>
                  {projFiles.length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>暂无附件</div>
                  ) : (
                    projFiles.map((f, i) => (
                      <a
                        key={i}
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-2 rounded-[10px] flex items-center gap-2 text-xs hover:underline"
                        style={{ background: 'var(--c-elevated)', color: 'var(--c-text)' }}
                      >
                        <Paperclip size={13} strokeWidth={1.5} />
                        <span className="truncate">{f.original_name}</span>
                      </a>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Payment Accounts */}
          {tab === 'accounts' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>
                  提付款申请时将从以下启用账户中选择；对公账户需填写收款人全称、开户行与银行账号。
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionErr('');
                      setAccForm({
                        supplier_id: 0,
                        supplier_name: '',
                        channel_id: meta?.channels?.[0]?.id || 1,
                        bank_name: '',
                        bank_account_no: '',
                        payee_name: '',
                        account_info: '',
                        remark: '',
                        save_to_library: true,
                      });
                      setAccModal(true);
                    }}
                    className="btn-primary text-xs py-1.5"
                  >
                    <Plus size={14} strokeWidth={1.75} />
                    <span>新增付款账户</span>
                  </button>
                )}
              </div>

              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">供应商 / 收款方</th>
                      <th scope="col">付款渠道</th>
                      <th scope="col">收款账号信息</th>
                      <th scope="col">状态</th>
                      {canManage && <th scope="col" style={{ textAlign: 'right' }}>操作</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(data.payment_accounts || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-center py-8 text-xs" style={{ color: 'var(--c-text-3)' }}>
                          暂未配置项目付款账户
                        </td>
                      </tr>
                    ) : (
                      (data.payment_accounts || []).map((a: ProjectPaymentAccount) => (
                        <tr key={a.id}>
                          <td className="font-medium">{a.supplier_name}</td>
                          <td>
                            <span>{a.channel?.name}</span>
                            {a.channel && (a.channel.is_flex_employment || Number(a.channel.fee_rate) > 0) && (
                              <span className="ml-1.5 text-xs num" style={{ color: 'var(--c-warn)' }}>
                                {fmtPercent(a.channel.fee_rate, true)}
                              </span>
                            )}
                          </td>
                          <td style={{ color: 'var(--c-text-2)' }}>
                            {a.payee_name || a.bank_name || a.bank_account_no ? (
                              <div className="text-xs space-y-0.5">
                                <div>
                                  <span style={{ color: 'var(--c-text-3)' }}>收款人：</span>
                                  {a.payee_name}
                                  <span className="mx-1.5" style={{ color: 'var(--c-text-3)' }}>·</span>
                                  {a.bank_name}
                                </div>
                                <div className="mono text-[11px]" style={{ color: 'var(--c-text-3)' }}>
                                  {a.bank_account_no}
                                </div>
                              </div>
                            ) : (
                              a.account_info || '—'
                            )}
                          </td>
                          <td>
                            <StatusPill label={a.status === 'active' ? '启用' : '已归档'} tone={a.status === 'active' ? 'pos' : 'neutral'} />
                          </td>
                          {canManage && (
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  submitAction(
                                    () =>
                                      apiFetch(`/api/projects/${proj.id}/payment-accounts/${a.id}`, {
                                        method: 'DELETE',
                                      }),
                                    () => {}
                                  )
                                }
                                className="text-xs cursor-pointer"
                                style={{ color: 'var(--c-neg)' }}
                              >
                                移除/归档
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 3: Payment Requests (V2 Rule #7: click to inspect single voucher detail) */}
          {tab === 'payments' && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">申请单号</th>
                    <th scope="col">用途</th>
                    <th scope="col">供应商 / 渠道</th>
                    <th scope="col" style={{ textAlign: 'right' }}>金额</th>
                    <th scope="col" style={{ textAlign: 'right' }}>手续费</th>
                    <th scope="col">申请人</th>
                    <th scope="col">状态</th>
                    <th scope="col">实付日期</th>
                    <th scope="col" style={{ textAlign: 'right' }}>凭证明细</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.payments || []).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center py-8 text-xs" style={{ color: 'var(--c-text-3)' }}>
                        暂无付款申请记录
                      </td>
                    </tr>
                  ) : (
                    (data.payments || []).map((p: PaymentRequest) => {
                      const st = PAYMENT_STATUS_META[p.status] || PAYMENT_STATUS_META.draft;
                      return (
                        <tr key={p.id} onClick={() => setInspectPayment(p)} className="cursor-pointer">
                          <td className="mono text-xs">{p.request_no}</td>
                          <td className="font-medium">{p.purpose}</td>
                          <td>
                            <div>{p.supplier_name_snapshot}</div>
                            <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>{p.channel_name_snapshot}</div>
                          </td>
                          <td className="num font-medium" style={{ textAlign: 'right' }}>{fmtMoney(p.amount)}</td>
                          <td className="num" style={{ textAlign: 'right', color: 'var(--c-text-2)' }}>{fmtMoney(p.flex_fee_amount)}</td>
                          <td>{p.applicant?.real_name}</td>
                          <td><StatusPill label={st.label} tone={st.tone} /></td>
                          <td className="num text-xs" style={{ color: 'var(--c-text-2)' }}>{fmtDate(p.paid_date)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectPayment(p);
                              }}
                              className="inline-flex items-center gap-1 text-xs cursor-pointer hover:underline font-medium"
                              style={{ color: p.status === 'pending_review' && hasRole('finance', 'boss') ? 'var(--c-warn)' : 'var(--c-primary)' }}
                            >
                              <Eye size={13} strokeWidth={1.5} />
                              <span>
                                {p.status === 'pending_review' && hasRole('finance', 'boss')
                                  ? '审核 / 明细'
                                  : p.status === 'pending_payment' && hasRole('finance', 'boss')
                                  ? '打款 / 明细'
                                  : '查看凭证'}
                              </span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Tab 4: Quote Logs & Fee Adjustments */}
          {tab === 'adjustments' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">报价调整记录</h3>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionErr('');
                        setQuoteForm({ new_quote: String(proj.current_quote), reason: '' });
                        setQuoteModal(true);
                      }}
                      className="btn-ghost text-xs py-1"
                    >
                      + 调整报价
                    </button>
                  )}
                </div>
                {(data.quote_logs || []).length === 0 ? (
                  <div className="p-4 rounded-[10px] text-xs text-center" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}>
                    暂无调价记录
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(data.quote_logs || []).map((q: any) => (
                      <div key={q.id} className="p-3 rounded-[10px] text-xs space-y-1" style={{ background: 'var(--c-elevated)' }}>
                        <div className="flex justify-between num">
                          <span className="font-medium">
                            {fmtMoney(q.old_quote)} → {fmtMoney(q.new_quote)}
                          </span>
                          <span style={{ color: Number(q.delta_amount) >= 0 ? 'var(--c-pos)' : 'var(--c-neg)' }}>
                            {Number(q.delta_amount) >= 0 ? '+' : ''}
                            {fmtMoney(q.delta_amount)}
                          </span>
                        </div>
                        <div style={{ color: 'var(--c-text-2)' }}>原因：{q.reason}</div>
                        <div style={{ color: 'var(--c-text-3)' }}>
                          {q.operator?.real_name} · {fmtDate(q.created_at)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">灵活就业手续费调整</h3>
                  {!isLocked && hasRole('finance', 'boss') && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionErr('');
                        setFeeModal(true);
                      }}
                      className="btn-ghost text-xs py-1"
                    >
                      + 新增调整
                    </button>
                  )}
                </div>
                <div className="p-3 rounded-[10px] text-xs flex justify-between num" style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}>
                  <span>系统按渠道自动计算：{fmtMoney(fin.flex_fee_auto)}</span>
                  <span>手工调整合计：{fmtMoney(fin.flex_fee_adj)}</span>
                </div>
                {(data.fee_adjustments || []).length === 0 ? (
                  <div className="p-4 rounded-[10px] text-xs text-center" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}>
                    无手工手续费调整记录
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(data.fee_adjustments || []).map((a: any) => (
                      <div key={a.id} className="p-3 rounded-[10px] text-xs flex items-start justify-between gap-2" style={{ background: 'var(--c-elevated)' }}>
                        <div className="space-y-1">
                          <div className="font-medium num">
                            {Number(a.amount) >= 0 ? '+' : ''}
                            {fmtMoney(a.amount)} · {fmtDate(a.occurred_date)}
                          </div>
                          <div style={{ color: 'var(--c-text-2)' }}>原因：{a.reason}</div>
                        </div>
                        {!isLocked && hasRole('finance', 'boss') && (
                          <button
                            type="button"
                            onClick={() =>
                              submitAction(
                                () => apiFetch(`/api/projects/${proj.id}/fee-adjustments/${a.id}`, { method: 'DELETE' }),
                                () => {}
                              )
                            }
                            className="cursor-pointer"
                            style={{ color: 'var(--c-text-3)' }}
                          >
                            <Trash2 size={14} strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 5: Receipts */}
          {tab === 'receipts' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs num" style={{ color: 'var(--c-text-2)' }}>
                  已回款 <strong>{fmtMoney(fin.received_total)}</strong> · 待回款 <strong>{fmtMoney(fin.unpaid_amount)}</strong>
                  {fin.is_over_received && (
                    <span className="ml-2" style={{ color: 'var(--c-warn)' }}>
                      超额回款 {fmtMoney(fin.over_received_amount)}
                    </span>
                  )}
                </div>
                {hasRole('finance', 'boss') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionErr('');
                      setReceiptFiles([]);
                      setReceiptModal(true);
                    }}
                    className="btn-primary text-xs py-1.5"
                  >
                    <Plus size={14} strokeWidth={1.75} />
                    <span>新增回款记录</span>
                  </button>
                )}
              </div>

              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">收款日期</th>
                      <th scope="col" style={{ textAlign: 'right' }}>回款金额</th>
                      <th scope="col">收款方式</th>
                      <th scope="col">开票留档</th>
                      <th scope="col">凭证</th>
                      <th scope="col">备注</th>
                      <th scope="col" style={{ textAlign: 'right' }}>凭证明细</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.receipts || []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="text-center py-8 text-xs" style={{ color: 'var(--c-text-3)' }}>
                          暂无回款记录
                        </td>
                      </tr>
                    ) : (
                      (data.receipts || []).map((r: ProjectReceipt) => {
                        const vFiles = parseJSON<FileItem[]>(r.voucher_attachments_json, []);
                        return (
                          <tr
                            key={r.id}
                            onClick={() => setInspectReceipt(r)}
                            className="cursor-pointer"
                          >
                            <td className="num">{fmtDate(r.received_at)}</td>
                            <td className="num font-medium" style={{ textAlign: 'right', color: 'var(--c-pos)' }}>
                              {fmtMoney(r.amount)}
                            </td>
                            <td>{r.receipt_method}</td>
                            <td>
                              {r.invoice_status === 'special_vat'
                                ? `专票 ${r.invoice_no || ''}`
                                : r.invoice_status === 'normal_vat'
                                ? `普票 ${r.invoice_no || ''}`
                                : '未开票'}
                            </td>
                            <td>
                              {vFiles.length === 0 ? (
                                <span style={{ color: 'var(--c-text-3)' }}>—</span>
                              ) : (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs num"
                                  style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                                >
                                  <Paperclip size={11} strokeWidth={1.6} />
                                  <span>{vFiles.length} 份凭证</span>
                                </span>
                              )}
                            </td>
                            <td style={{ color: 'var(--c-text-2)' }}>{r.remark || '—'}</td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInspectReceipt(r);
                                }}
                                className="inline-flex items-center gap-1 text-xs cursor-pointer hover:underline font-medium"
                                style={{ color: 'var(--c-primary)' }}
                              >
                                <Eye size={13} strokeWidth={1.5} />
                                <span>查看明细</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 6: HR Costs, Tax Breakdown & Commissions */}
          {tab === 'hr' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">项目人员成本（合计 {fmtMoney(fin.hr_cost_total)}）</h3>
                  {!isLocked && hasRole('hr', 'boss') && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActionErr('');
                          setHrForm({ member_name: '项目整体人员成本', role_desc: '整体核算', amount: '', is_lump_sum: true, remark: '' });
                          setHrModal(true);
                        }}
                        className="btn-ghost text-xs py-1"
                      >
                        快捷录整体
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActionErr('');
                          setHrForm({ member_name: '', role_desc: '', amount: '', is_lump_sum: false, remark: '' });
                          setHrModal(true);
                        }}
                        className="btn-primary text-xs py-1"
                      >
                        + 按人添加
                      </button>
                    </div>
                  )}
                </div>

                {(data.hr_costs || []).length === 0 ? (
                  <div className="p-4 rounded-[10px] text-xs text-center" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}>
                    人事尚未录入人员成本
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(data.hr_costs || []).map((h: any) => (
                      <div key={h.id} className="p-3 rounded-[10px] text-xs flex items-center justify-between" style={{ background: 'var(--c-elevated)' }}>
                        <div>
                          <div className="font-medium">
                            {h.member_name} {h.role_desc ? `· ${h.role_desc}` : ''}
                          </div>
                          {h.remark && <div style={{ color: 'var(--c-text-3)' }}>{h.remark}</div>}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="num font-medium">{fmtMoney(h.amount)}</span>
                          {!isLocked && hasRole('hr', 'boss') && (
                            <button
                              type="button"
                              onClick={() =>
                                submitAction(
                                  () => apiFetch(`/api/projects/${proj.id}/hr-costs/${h.id}`, { method: 'DELETE' }),
                                  () => {}
                                )
                              }
                              className="cursor-pointer"
                              style={{ color: 'var(--c-text-3)' }}
                            >
                              <Trash2 size={14} strokeWidth={1.5} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tax Detail */}
                <div className="pt-3 space-y-2">
                  <h3 className="text-sm font-medium">税费核算明细（合计 {fmtMoney(fin.tax_total)}）</h3>
                  {(fin.tax_details || []).map((t: any, idx: number) => (
                    <div key={idx} className="px-3 py-2 rounded-[10px] text-xs flex justify-between num" style={{ background: 'var(--c-elevated)' }}>
                      <span>
                        {t.name}（{fmtMoney(t.base_amount)} × {fmtPercent(t.tax_rate, true)}）
                      </span>
                      <span className="font-medium">{fmtMoney(t.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Commission Breakdown */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">提成核算明细</h3>
                  <StatusPill
                    label={data.is_snapshot_locked ? '已完结锁定快照' : '执行中实时试算'}
                    tone={data.is_snapshot_locked ? 'pos' : 'primary'}
                  />
                </div>

                <div className="p-4 rounded-[12px] space-y-3" style={{ background: 'var(--c-elevated)' }}>
                  <div className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                    组员提成（基数：项目总利润 {fmtMoney(fin.gross_profit)} · 每月 10 号结算）
                  </div>
                  {(fin.member_commissions || []).length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>无可见组员提成记录</div>
                  ) : (
                    (fin.member_commissions || []).map((mc: any) => (
                      <div key={mc.user_id} className="flex items-center justify-between text-xs num">
                        <span>
                          {mc.real_name}（比例 {fmtPercent(mc.rate, true)}）
                        </span>
                        <span className="font-semibold">{fmtMoney(mc.amount)}</span>
                      </div>
                    ))
                  )}
                </div>

                {!(user?.roles.length === 1 && user.roles[0] === 'sales') && (
                  <div className="p-4 rounded-[12px] space-y-2" style={{ background: 'var(--c-elevated)' }}>
                    <div className="text-xs font-medium" style={{ color: 'var(--c-text-2)' }}>
                      业务组长提成（基数：项目净利润 {fmtMoney(fin.net_profit)} · 每季首月 10 号结算）
                    </div>
                    <div className="flex items-center justify-between text-xs num">
                      <span>
                        {fin.leader_name}（比例 {fmtPercent(fin.leader_rate, true)}）
                      </span>
                      <span className="font-semibold" style={{ color: 'var(--c-primary)' }}>
                        {fmtMoney(fin.leader_commission)}
                      </span>
                    </div>
                  </div>
                )}

                {isLocked && (
                  <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-[10px]" style={{ background: 'var(--c-pos-soft)', color: 'var(--c-pos)' }}>
                    <Lock size={14} strokeWidth={1.5} />
                    <span>该项目已于 {fmtDate(proj.completed_at)} 完结锁定，后台调整费率或提成比例不会影响此项目结果。</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Single Payment Voucher Inspection Modal (V2 Rule #7) */}
      <PaymentVoucherModal
        payment={inspectPayment}
        onClose={() => setInspectPayment(null)}
        onUpdated={refresh}
      />

      {/* Single Receipt Detail & Voucher Inspection Modal */}
      <ReceiptDetailModal
        receipt={inspectReceipt}
        projectFallback={{
          id: proj.id,
          project_code: proj.project_code,
          name: proj.name,
          customer: proj.customer,
        }}
        onClose={() => setInspectReceipt(null)}
      />

      {/* Modals */}
      <Modal open={quoteModal} title="调整项目报价" onClose={() => setQuoteModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}/quote-adjust`, { method: 'POST', body: JSON.stringify(quoteForm) }),
              () => setQuoteModal(false)
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>调整后新报价（元）*</label>
            <input required type="number" step="0.01" min="0" className="field-input num" value={quoteForm.new_quote} onChange={(e) => setQuoteForm({ ...quoteForm, new_quote: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>修改原因 *</label>
            <textarea required rows={3} className="field-input" placeholder="请写明增减报价原因" value={quoteForm.reason} onChange={(e) => setQuoteForm({ ...quoteForm, reason: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQuoteModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存调价</button>
          </div>
        </form>
      </Modal>

      <Modal open={accModal} title="新增项目付款账户" onClose={() => setAccModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () =>
                apiFetch(`/api/projects/${proj.id}/payment-accounts`, {
                  method: 'POST',
                  body: JSON.stringify({
                    ...accForm,
                    supplier_id: accForm.supplier_id || null,
                  }),
                }),
              () => setAccModal(false)
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>从常用供应商库快速填充（可选）</label>
            <CustomSelect
              value={String(accForm.supplier_id)}
              searchable
              onChange={(v) => {
                const sid = Number(v);
                const sup = (meta?.suppliers || []).find((s: any) => s.id === sid);
                if (sup) {
                  setAccForm({
                    ...accForm,
                    supplier_id: sid,
                    supplier_name: sup.name,
                    channel_id: sup.default_channel_id || accForm.channel_id,
                    account_info: sup.account_info || '',
                  });
                } else {
                  setAccForm({ ...accForm, supplier_id: 0 });
                }
              }}
              options={[
                { value: '0', label: '手动输入新收款方' },
                ...(meta?.suppliers || []).map((s: any) => ({
                  value: String(s.id),
                  label: s.name,
                  description: s.default_channel?.name ? `默认渠道：${s.default_channel.name}` : undefined,
                })),
              ]}
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>供应商 / 收款方名称 *</label>
            <input required className="field-input" value={accForm.supplier_name} onChange={(e) => setAccForm({ ...accForm, supplier_name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>付款渠道 *</label>
            <CustomSelect
              value={String(accForm.channel_id)}
              searchable={false}
              onChange={(v) => setAccForm({ ...accForm, channel_id: Number(v) })}
              options={(meta?.channels || []).map((ch: any) => ({
                value: String(ch.id),
                label: ch.name,
                description:
                  ch.is_flex_employment || Number(ch.fee_rate) > 0
                    ? `含手续费 ${fmtPercent(ch.fee_rate, true)}`
                    : undefined,
              }))}
            />
          </div>

          {/* V2 Rule #3: Corporate channel requires Bank Name, Bank Account No, Payee Name */}
          {isAccCorporate ? (
            <div className="space-y-3 p-3.5 rounded-[12px]" style={{ background: 'var(--c-elevated)' }}>
              <div className="text-[11px] font-medium" style={{ color: 'var(--c-primary)' }}>
                对公账户必填三要素
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>收款人全称 *</label>
                <input
                  required
                  className="field-input"
                  placeholder="例如：上海某某文化传媒有限公司"
                  value={accForm.payee_name}
                  onChange={(e) => setAccForm({ ...accForm, payee_name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>开户行 *</label>
                <input
                  required
                  className="field-input"
                  placeholder="例如：招商银行上海徐家汇支行"
                  value={accForm.bank_name}
                  onChange={(e) => setAccForm({ ...accForm, bank_name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--c-text-2)' }}>银行账号 *</label>
                <input
                  required
                  className="field-input mono"
                  placeholder="请输入对公银行账号"
                  value={accForm.bank_account_no}
                  onChange={(e) => setAccForm({ ...accForm, bank_account_no: e.target.value })}
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>收款账号 / 说明（文本）</label>
              <textarea
                rows={2}
                className="field-input"
                placeholder="填写支付宝/微信/云账户或其他收款说明"
                value={accForm.account_info}
                onChange={(e) => setAccForm({ ...accForm, account_info: e.target.value })}
              />
            </div>
          )}

          {!accForm.supplier_id && (
            <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--c-text-2)' }}>
              <input type="checkbox" checked={accForm.save_to_library} onChange={(e) => setAccForm({ ...accForm, save_to_library: e.target.checked })} />
              同步保存至全局常用供应商库
            </label>
          )}
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAccModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存账户</button>
          </div>
        </form>
      </Modal>

      <Modal open={payModal} title="发起付款申请" onClose={() => setPayModal(false)} widthClass="max-w-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () =>
                apiFetch('/api/payments', {
                  method: 'POST',
                  body: JSON.stringify({
                    project_id: proj.id,
                    payment_account_id: Number(payForm.payment_account_id),
                    purpose: payForm.purpose,
                    amount: payForm.amount,
                    remark: payForm.remark,
                    apply_attachments_json: JSON.stringify(payFiles),
                    doc_links_json: '[]',
                    submit_immediately: payForm.submit_immediately,
                  }),
                }),
              () => setPayModal(false)
            );
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs" style={{ color: 'var(--c-text-2)' }}>
                项目付款账户（单申请仅选单一渠道）*
              </label>
              <button
                type="button"
                onClick={() => {
                  setQuickAccErr('');
                  setQuickAccOpen((v) => !v);
                  if (!quickAccForm.channel_id && meta?.channels?.[0]?.id) {
                    setQuickAccForm((f) => ({ ...f, channel_id: meta.channels[0].id }));
                  }
                }}
                className="text-xs font-medium cursor-pointer"
                style={{ color: 'var(--c-primary)' }}
              >
                {quickAccOpen ? '收起快速添加' : '+ 快速添加付款账户'}
              </button>
            </div>

            {activeAccounts.length === 0 && !quickAccOpen ? (
              <div
                className="text-xs p-3 rounded-[10px] flex items-center justify-between gap-2"
                style={{ background: 'var(--c-warn-soft)', color: 'var(--c-warn)' }}
              >
                <span>该项目尚未配置启用付款账户</span>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAccErr('');
                    setQuickAccForm((f) => ({ ...f, channel_id: f.channel_id || meta?.channels?.[0]?.id || 0 }));
                    setQuickAccOpen(true);
                  }}
                  className="font-semibold underline cursor-pointer shrink-0"
                >
                  立即添加
                </button>
              </div>
            ) : activeAccounts.length > 0 ? (
              <CustomSelect
                value={String(payForm.payment_account_id)}
                onChange={(v) => setPayForm({ ...payForm, payment_account_id: Number(v) })}
                options={activeAccounts.map((a) => ({
                  value: String(a.id),
                  label: `${a.supplier_name} · ${a.channel?.name || ''}`,
                  description:
                    a.account_info ||
                    (a.channel && Number(a.channel.fee_rate) > 0
                      ? `手续费 ${fmtPercent(a.channel.fee_rate, true)}`
                      : undefined),
                }))}
              />
            ) : null}

            {/* Inline Quick-Add Payment Account Panel */}
            {quickAccOpen && (() => {
              const qCh = (meta?.channels || []).find((c: any) => c.id === quickAccForm.channel_id);
              const qCorp = isCorporateChannel(qCh?.name);
              const handleQuickAddAccount = async () => {
                setQuickAccErr('');
                if (!quickAccForm.supplier_name.trim()) {
                  setQuickAccErr('请填写供应商 / 收款方名称');
                  return;
                }
                if (!quickAccForm.channel_id) {
                  setQuickAccErr('请选择付款渠道');
                  return;
                }
                if (qCorp && (!quickAccForm.payee_name.trim() || !quickAccForm.bank_name.trim() || !quickAccForm.bank_account_no.trim())) {
                  setQuickAccErr('对公账户请完整填写收款人全称、开户行与银行账号');
                  return;
                }
                setQuickAccSaving(true);
                try {
                  const res = await apiFetch<{ payment_account: ProjectPaymentAccount }>(
                    `/api/projects/${proj.id}/payment-accounts`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        supplier_id: quickAccForm.supplier_id || null,
                        supplier_name: quickAccForm.supplier_name.trim(),
                        channel_id: Number(quickAccForm.channel_id),
                        payee_name: qCorp ? quickAccForm.payee_name.trim() : '',
                        bank_name: qCorp ? quickAccForm.bank_name.trim() : '',
                        bank_account_no: qCorp ? quickAccForm.bank_account_no.trim() : '',
                        account_info: qCorp ? '' : quickAccForm.account_info.trim(),
                        save_to_library: quickAccForm.save_to_library,
                      }),
                    }
                  );
                  await refresh();
                  if (res?.payment_account?.id) {
                    setPayForm((p) => ({ ...p, payment_account_id: res.payment_account.id }));
                  }
                  setQuickAccForm({
                    supplier_id: 0,
                    supplier_name: '',
                    channel_id: meta?.channels?.[0]?.id || 0,
                    payee_name: '',
                    bank_name: '',
                    bank_account_no: '',
                    account_info: '',
                    save_to_library: true,
                  });
                  setQuickAccOpen(false);
                } catch (ex: any) {
                  setQuickAccErr(ex?.message || '快速添加账户失败');
                } finally {
                  setQuickAccSaving(false);
                }
              };

              return (
                <div
                  className="p-3.5 rounded-[12px] space-y-3 border"
                  style={{ background: 'var(--c-elevated)', borderColor: 'var(--c-hairline-strong)' }}
                >
                  <div className="text-xs font-semibold" style={{ color: 'var(--c-text)' }}>
                    快速新增本项目付款账户
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                        从常用供应商选取（可选）
                      </label>
                      <CustomSelect
                        size="sm"
                        value={String(quickAccForm.supplier_id)}
                        placeholder="手动输入或搜索供应商"
                        onChange={(v) => {
                          const sid = Number(v);
                          const sup = (meta?.suppliers || []).find((s: any) => s.id === sid);
                          setQuickAccForm((f) => ({
                            ...f,
                            supplier_id: sid,
                            supplier_name: sup ? sup.name : f.supplier_name,
                            channel_id: sup?.default_channel_id || f.channel_id,
                            account_info: sup?.account_info || f.account_info,
                          }));
                        }}
                        options={[
                          { value: '0', label: '手动输入新收款方' },
                          ...(meta?.suppliers || []).map((s: any) => ({
                            value: String(s.id),
                            label: s.name,
                            description: s.category || undefined,
                          })),
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                        付款渠道 *
                      </label>
                      <CustomSelect
                        size="sm"
                        value={String(quickAccForm.channel_id)}
                        searchable={false}
                        onChange={(v) => setQuickAccForm((f) => ({ ...f, channel_id: Number(v) }))}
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
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                      收款方 / 供应商名称 *
                    </label>
                    <input
                      className="field-input"
                      placeholder="例如：五毛一锤 / 博主批量结款"
                      value={quickAccForm.supplier_name}
                      onChange={(e) => setQuickAccForm((f) => ({ ...f, supplier_name: e.target.value }))}
                    />
                  </div>
                  {qCorp ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                          收款人全称 *
                        </label>
                        <input
                          className="field-input"
                          placeholder="请输入对公收款人全称"
                          value={quickAccForm.payee_name}
                          onChange={(e) => setQuickAccForm((f) => ({ ...f, payee_name: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                          开户行 *
                        </label>
                        <input
                          className="field-input"
                          placeholder="例如：招商银行上海分行"
                          value={quickAccForm.bank_name}
                          onChange={(e) => setQuickAccForm((f) => ({ ...f, bank_name: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                          银行账号 *
                        </label>
                        <input
                          className="field-input mono"
                          placeholder="请输入对公银行账号"
                          value={quickAccForm.bank_account_no}
                          onChange={(e) => setQuickAccForm((f) => ({ ...f, bank_account_no: e.target.value }))}
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                        收款账户说明（选填）
                      </label>
                      <input
                        className="field-input"
                        placeholder="填写支付宝/微信/云账户或其他收款说明"
                        value={quickAccForm.account_info}
                        onChange={(e) => setQuickAccForm((f) => ({ ...f, account_info: e.target.value }))}
                      />
                    </div>
                  )}
                  {quickAccErr && (
                    <div className="text-xs" style={{ color: 'var(--c-neg)' }}>
                      {quickAccErr}
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: 'var(--c-text-2)' }}>
                      <input
                        type="checkbox"
                        checked={quickAccForm.save_to_library}
                        onChange={(e) => setQuickAccForm((f) => ({ ...f, save_to_library: e.target.checked }))}
                      />
                      <span>同时沉淀到常用供应商库</span>
                    </label>
                    <button
                      type="button"
                      disabled={quickAccSaving}
                      onClick={handleQuickAddAccount}
                      className="btn-primary text-xs py-1.5"
                    >
                      {quickAccSaving ? '保存中...' : '保存并选中该账户'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>付款用途 *</label>
              <input required className="field-input" placeholder="例如：第二期达人结款" value={payForm.purpose} onChange={(e) => setPayForm({ ...payForm, purpose: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>付款金额（元）*</label>
              <input required type="number" step="0.01" min="0.01" className="field-input num" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>结款明细或发票附件（选填）</label>
            <FileUploader files={payFiles} onChange={setPayFiles} label="上传申请附件" />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>申请备注</label>
            <input className="field-input" value={payForm.remark} onChange={(e) => setPayForm({ ...payForm, remark: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={activeAccounts.length === 0 || !payForm.payment_account_id}
              onClick={() => setPayForm((p) => ({ ...p, submit_immediately: false }))}
              className="btn-ghost"
            >
              存为草稿
            </button>
            <button
              type="submit"
              disabled={activeAccounts.length === 0 || !payForm.payment_account_id}
              onClick={() => setPayForm((p) => ({ ...p, submit_immediately: true }))}
              className="btn-primary"
            >
              提交审核
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={feeModal} title="新增灵活就业手续费调整" onClose={() => setFeeModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}/fee-adjustments`, { method: 'POST', body: JSON.stringify(feeForm) }),
              () => setFeeModal(false)
            );
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>调整金额（可正可负）*</label>
              <input required type="number" step="0.01" className="field-input num" value={feeForm.amount} onChange={(e) => setFeeForm({ ...feeForm, amount: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>发生日期 *</label>
              <DatePicker value={feeForm.occurred_date} onChange={(v) => setFeeForm({ ...feeForm, occurred_date: v })} />
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>调整原因 *</label>
            <textarea required rows={2} className="field-input" value={feeForm.reason} onChange={(e) => setFeeForm({ ...feeForm, reason: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFeeModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存调整</button>
          </div>
        </form>
      </Modal>

      <Modal open={receiptModal} title="登记项目回款" onClose={() => setReceiptModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () =>
                apiFetch('/api/receipts', {
                  method: 'POST',
                  body: JSON.stringify({
                    project_id: proj.id,
                    ...receiptForm,
                    voucher_attachments_json: JSON.stringify(receiptFiles),
                  }),
                }),
              () => setReceiptModal(false)
            );
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>回款金额（元）*</label>
              <input required type="number" step="0.01" min="0.01" className="field-input num" value={receiptForm.amount} onChange={(e) => setReceiptForm({ ...receiptForm, amount: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>收款日期 *</label>
              <DatePicker value={receiptForm.received_at} onChange={(v) => setReceiptForm({ ...receiptForm, received_at: v })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>收款方式 *</label>
              <CustomSelect
                value={receiptForm.receipt_method}
                searchable={false}
                onChange={(v) => setReceiptForm({ ...receiptForm, receipt_method: v })}
                options={(meta?.receipt_methods || []).map((m: any) => ({
                  value: m.name,
                  label: m.name,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>开票状态（可选）</label>
              <CustomSelect
                value={receiptForm.invoice_status}
                searchable={false}
                onChange={(v) =>
                  setReceiptForm({
                    ...receiptForm,
                    invoice_status: v,
                    invoice_no: v === 'unbilled' ? '' : receiptForm.invoice_no,
                  })
                }
                options={[
                  { value: 'unbilled', label: '未开票' },
                  { value: 'special_vat', label: '已开专票' },
                  { value: 'normal_vat', label: '已开普票' },
                ]}
              />
            </div>
          </div>
          {receiptForm.invoice_status !== 'unbilled' && (
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>发票号码（选填）</label>
              <input className="field-input" value={receiptForm.invoice_no} onChange={(e) => setReceiptForm({ ...receiptForm, invoice_no: e.target.value })} />
            </div>
          )}
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>回款凭证截图 / 回单</label>
            <FileUploader files={receiptFiles} onChange={setReceiptFiles} label="上传回款凭证" />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>备注</label>
            <input className="field-input" value={receiptForm.remark} onChange={(e) => setReceiptForm({ ...receiptForm, remark: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReceiptModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存回款</button>
          </div>
        </form>
      </Modal>

      <Modal open={hrModal} title="录入项目人员成本" onClose={() => setHrModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}/hr-costs`, { method: 'POST', body: JSON.stringify(hrForm) }),
              () => setHrModal(false)
            );
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>成员 / 项名称 *</label>
              <input required className="field-input" value={hrForm.member_name} onChange={(e) => setHrForm({ ...hrForm, member_name: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>岗位 / 说明</label>
              <input className="field-input" value={hrForm.role_desc} onChange={(e) => setHrForm({ ...hrForm, role_desc: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>人员成本金额（元）*</label>
            <input required type="number" step="0.01" min="0" className="field-input num" value={hrForm.amount} onChange={(e) => setHrForm({ ...hrForm, amount: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>备注</label>
            <input className="field-input" value={hrForm.remark} onChange={(e) => setHrForm({ ...hrForm, remark: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setHrModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存人员成本</button>
          </div>
        </form>
      </Modal>

      <Modal open={completeModal} title="确认将项目设为已完成" onClose={() => setCompleteModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}/complete`, { method: 'POST', body: JSON.stringify(completeForm) }),
              () => setCompleteModal(false)
            );
          }}
          className="space-y-4"
        >
          <div className="p-3.5 rounded-[12px] text-xs space-y-1.5 num" style={{ background: 'var(--c-elevated)' }}>
            <div>当前报价：{fmtMoney(fin.quote)} · 已回款：{fmtMoney(fin.received_total)}</div>
            <div>项目总利润：{fmtMoney(fin.gross_profit)} · 项目净利润：{fmtMoney(fin.net_profit)}</div>
            <div>组员提成合计：{fmtMoney(fin.member_commission_total)} · 组长提成：{fmtMoney(fin.leader_commission)}</div>
          </div>
          {fin.receipt_status !== 'full' && (
            <div className="space-y-2">
              <div className="p-3 rounded-[10px] text-xs" style={{ background: 'var(--c-warn-soft)', color: 'var(--c-warn)' }}>
                提醒：该项目尚未全额回款（待回款 {fmtMoney(fin.unpaid_amount)}）。如确认强行完结，请填写说明。
              </div>
              <textarea
                required
                rows={2}
                className="field-input"
                placeholder="填写未全额回款强行完结说明 *"
                value={completeForm.unpaid_complete_reason}
                onChange={(e) => setCompleteForm({ ...completeForm, unpaid_complete_reason: e.target.value })}
              />
            </div>
          )}
          {Number(fin.quote) <= 0 && (
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--c-warn)' }}>
              <input
                type="checkbox"
                checked={completeForm.confirm_zero_quote}
                onChange={(e) => setCompleteForm({ ...completeForm, confirm_zero_quote: e.target.checked })}
              />
              当前报价为 0.00，确认按零报价完结
            </label>
          )}
          <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>
            完结后将立即锁定项目核心财务数据，并固化当前税率与提成比例快照，进入对应月度/季度提成核算。
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCompleteModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">确认完结并锁数</button>
          </div>
        </form>
      </Modal>

      <Modal open={reopenModal} title="反完结重开项目" onClose={() => setReopenModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}/reopen`, { method: 'POST', body: JSON.stringify({ reason: reopenReason }) }),
              () => setReopenModal(false)
            );
          }}
          className="space-y-4"
        >
          <p className="text-xs" style={{ color: 'var(--c-text-2)' }}>
            仅关联提成尚未发放的项目允许反完结。重开后将失效当前快照并允许继续修改数据。
          </p>
          <textarea
            required
            rows={2}
            className="field-input"
            placeholder="请填写反完结原因 *"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
          />
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReopenModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">确认反完结</button>
          </div>
        </form>
      </Modal>

      {/* Edit Project Modal (V2 Rule #1 + Style 3C MultiSelect) */}
      <Modal open={editModal} title="编辑项目基础信息" onClose={() => setEditModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAction(
              () => apiFetch(`/api/projects/${proj.id}`, { method: 'PUT', body: JSON.stringify(editForm) }),
              () => setEditModal(false)
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>项目名称 *</label>
            <input required className="field-input" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>负责人（仅限业务组长）*</label>
            <CustomSelect
              value={String(editForm.owner_id)}
              onChange={(v) => {
                const oid = Number(v);
                setEditForm((prev) => ({
                  ...prev,
                  owner_id: oid,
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
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>参与业务员（仅限组员，可多选）</label>
            <MultiSelect
              values={editForm.member_ids.map(String)}
              onChange={(vals) => setEditForm({ ...editForm, member_ids: vals.map(Number) })}
              placeholder="点击选择参与该项目的组员"
              emptyText="暂无可选组员"
              options={salesUsersAll
                .filter((u: any) => u.id !== editForm.owner_id)
                .map((u: any) => ({
                  value: String(u.id),
                  label: u.real_name,
                  sublabel: u.department?.name || '未分组',
                }))}
            />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>备注</label>
            <input className="field-input" value={editForm.remark} onChange={(e) => setEditForm({ ...editForm, remark: e.target.value })} />
          </div>
          {actionErr && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{actionErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存修改</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
