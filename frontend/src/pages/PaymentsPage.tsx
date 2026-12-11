import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Paperclip, Download, Eye } from 'lucide-react';
import { apiFetch, fmtMoney, fmtPercent, fmtDate, parseJSON } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PaymentRequest, FileItem, DocLink } from '../types';
import { Modal, MoneyDisplay, StatusPill, FileUploader, PAYMENT_STATUS_META } from '../components/UI';
import { DatePicker } from '../components/DatePicker';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { PaymentVoucherModal } from '../components/PaymentVoucherModal';

export const PaymentsPage: React.FC = () => {
  const { hasRole, user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [statusTab, setStatusTab] = useState<'pending_review' | 'pending_payment' | 'draft' | 'paid' | 'all'>(
    hasRole('finance', 'boss') ? 'pending_review' : 'all'
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [voucherInspect, setVoucherInspect] = useState<PaymentRequest | null>(null);
  const [rejectModal, setRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [paidModal, setPaidModal] = useState(false);
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRemark, setPayRemark] = useState('');
  const [vouchers, setVouchers] = useState<FileItem[]>([]);
  const [err, setErr] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['payments', statusTab],
    queryFn: () =>
      apiFetch<{ items: PaymentRequest[]; counts: Record<string, number> }>(
        `/api/payments?status=${statusTab}`
      ),
  });

  const items = data?.items || [];
  const counts = data?.counts || {};
  const current = items.find((i) => i.id === selectedId) || items[0] || null;

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['payments'] });
    await qc.invalidateQueries({ queryKey: ['projects'] });
    await qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const runAction = async (fn: () => Promise<any>, onDone?: () => void) => {
    setErr('');
    try {
      await fn();
      await refresh();
      onDone?.();
    } catch (ex: any) {
      setErr(ex?.message || '操作失败');
    }
  };

  const isFinance = hasRole('finance', 'boss');

  const renderDetailPanel = (cur: PaymentRequest) => {
    const st = PAYMENT_STATUS_META[cur.status] || PAYMENT_STATUS_META.draft;
    const quote = Number(cur.project_quote || 0);
    const paidCost = Number(cur.project_paid_cost || 0);
    const afterCost = cur.status === 'paid' ? paidCost : paidCost + Number(cur.amount);
    const ratio = quote > 0 ? Math.round((afterCost / quote) * 100) : 0;
    const applyFiles = parseJSON<FileItem[]>(cur.apply_attachments_json, []);
    const docLinks = parseJSON<DocLink[]>(cur.doc_links_json, []);
    const voucherFiles = parseJSON<FileItem[]>(cur.voucher_attachments_json, []);
    const isApplicant = cur.applicant_id === user?.id || hasRole('boss');

    return (
      <div className="surface-card p-5 flex flex-col justify-between gap-5">
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs mono" style={{ color: 'var(--c-text-3)' }}>
                {cur.request_no}
              </div>
              <button
                type="button"
                onClick={() => navigate(`/projects/${cur.project_id}`)}
                className="text-base font-semibold mt-1 text-left hover:underline cursor-pointer"
                style={{ color: 'var(--c-text)' }}
              >
                {cur.project?.name || `项目 #${cur.project_id}`}
              </button>
              <div className="text-xs mt-1" style={{ color: 'var(--c-text-3)' }}>
                {cur.project?.customer?.name || '—'} · {cur.project?.project_code}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <StatusPill label={st.label} tone={st.tone} />
              <button
                type="button"
                onClick={() => setVoucherInspect(cur)}
                className="inline-flex items-center gap-1 text-xs cursor-pointer hover:underline"
                style={{ color: 'var(--c-primary)' }}
              >
                <Eye size={13} strokeWidth={1.5} />
                <span>查看单笔凭证明细</span>
              </button>
            </div>
          </div>

          <div className="p-4 rounded-[12px] grid grid-cols-2 gap-4" style={{ background: 'var(--c-elevated)' }}>
            <div>
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>申请金额</div>
              <div className="mt-1">
                <MoneyDisplay value={cur.amount} size="lg" />
              </div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>
                灵活就业手续费（{fmtPercent(cur.channel_fee_rate_snapshot, true)}）
              </div>
              <div className="mt-1">
                <MoneyDisplay
                  value={cur.flex_fee_amount}
                  size="lg"
                  color={Number(cur.flex_fee_amount) > 0 ? 'var(--c-warn)' : 'var(--c-text-3)'}
                />
              </div>
            </div>
          </div>

          {cur.reject_reason && cur.status === 'draft' && (
            <div className="p-3 rounded-[10px] text-xs" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
              驳回理由：{cur.reject_reason}
            </div>
          )}

          <dl className="grid grid-cols-2 gap-y-4 gap-x-4 text-xs">
            <div>
              <dt style={{ color: 'var(--c-text-3)' }}>收款供应商</dt>
              <dd className="font-medium mt-1 text-[13px]">{cur.supplier_name_snapshot}</dd>
            </div>
            <div>
              <dt style={{ color: 'var(--c-text-3)' }}>付款渠道</dt>
              <dd className="font-medium mt-1 text-[13px]">{cur.channel_name_snapshot}</dd>
            </div>
            {(cur.payment_account?.bank_name || cur.account_info_snapshot) && (
              <div className="col-span-2">
                <dt style={{ color: 'var(--c-text-3)' }}>收款账户信息</dt>
                {cur.payment_account?.bank_name || cur.payment_account?.bank_account_no ? (
                  <dd className="mt-1 space-y-0.5 text-xs" style={{ color: 'var(--c-text-2)' }}>
                    <div>收款人全称：{cur.payment_account.payee_name}</div>
                    <div>开户行：{cur.payment_account.bank_name}</div>
                    <div className="mono">银行账号：{cur.payment_account.bank_account_no}</div>
                  </dd>
                ) : (
                  <dd className="mt-1 text-[13px]" style={{ color: 'var(--c-text-2)' }}>
                    {cur.account_info_snapshot}
                  </dd>
                )}
              </div>
            )}
            <div className="col-span-2">
              <dt style={{ color: 'var(--c-text-3)' }}>付款用途</dt>
              <dd className="font-medium mt-1 text-[13px]">{cur.purpose}</dd>
            </div>
            {cur.remark && (
              <div className="col-span-2">
                <dt style={{ color: 'var(--c-text-3)' }}>申请备注</dt>
                <dd className="mt-1 text-[13px]" style={{ color: 'var(--c-text-2)' }}>{cur.remark}</dd>
              </div>
            )}

            {(docLinks.length > 0 || applyFiles.length > 0) && (
              <div className="col-span-2 space-y-1.5">
                <dt style={{ color: 'var(--c-text-3)' }}>关联文档与申请附件</dt>
                {docLinks.map((l, idx) => (
                  <a
                    key={idx}
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-[10px] flex items-center gap-2 text-xs hover:underline"
                    style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
                  >
                    <ExternalLink size={13} strokeWidth={1.5} />
                    <span className="truncate">{l.title}</span>
                  </a>
                ))}
                {applyFiles.map((f, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setVoucherInspect(cur)}
                    className="w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-xs cursor-pointer hover-row"
                    style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Paperclip size={13} strokeWidth={1.5} />
                      <span className="truncate">{f.original_name}</span>
                    </span>
                    <span className="text-[11px] shrink-0" style={{ color: 'var(--c-primary)' }}>
                      预览
                    </span>
                  </button>
                ))}
              </div>
            )}

            {voucherFiles.length > 0 && (
              <div className="col-span-2 space-y-1.5">
                <dt style={{ color: 'var(--c-text-3)' }}>财务付款凭证（实付日期：{fmtDate(cur.paid_date)}）</dt>
                {voucherFiles.map((f, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setVoucherInspect(cur)}
                    className="w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-xs cursor-pointer"
                    style={{ background: 'var(--c-pos-soft)', color: 'var(--c-pos)' }}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Paperclip size={13} strokeWidth={1.5} />
                      <span className="truncate">{f.original_name}</span>
                    </span>
                    <span className="text-[11px] shrink-0 underline">查看凭证</span>
                  </button>
                ))}
              </div>
            )}
          </dl>

          {/* Budget Safety Bar */}
          {quote > 0 && (
            <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--c-hairline)' }}>
              <div className="flex justify-between text-xs num">
                <span style={{ color: 'var(--c-text-3)' }}>含本笔成本占报价（{fmtMoney(quote)}）</span>
                <span className="font-medium" style={{ color: ratio > 80 ? 'var(--c-neg)' : 'var(--c-pos)' }}>
                  {ratio}%
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--c-elevated)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, ratio)}%`,
                    background: ratio > 80 ? 'var(--c-neg)' : 'var(--c-primary)',
                  }}
                />
              </div>
            </div>
          )}

          {/* Approval Trail */}
          {(cur.approval_logs || []).length > 0 && (
            <div className="space-y-1.5 pt-3 border-t" style={{ borderColor: 'var(--c-hairline)' }}>
              <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>流转日志</div>
              {(cur.approval_logs || []).map((lg) => (
                <div key={lg.id} className="text-xs flex justify-between gap-2" style={{ color: 'var(--c-text-2)' }}>
                  <span className="truncate">
                    {lg.operator?.real_name}：{lg.comment || lg.action}
                  </span>
                  <span className="num shrink-0" style={{ color: 'var(--c-text-3)' }}>
                    {fmtDate(lg.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {cur.status === 'pending_review' && isFinance && (
            <>
              <button
                type="button"
                onClick={() => runAction(() => apiFetch(`/api/payments/${cur.id}/approve`, { method: 'POST', body: '{}' }))}
                className="btn-primary flex-1"
              >
                允许通过（进入待付款）
              </button>
              <button
                type="button"
                onClick={() => {
                  setErr('');
                  setRejectReason('');
                  setRejectModal(true);
                }}
                className="btn-danger-ghost"
              >
                驳回
              </button>
            </>
          )}
          {cur.status === 'pending_review' && isApplicant && (
            <button
              type="button"
              onClick={() => runAction(() => apiFetch(`/api/payments/${cur.id}/withdraw`, { method: 'POST' }))}
              className="btn-ghost"
            >
              撤回至待提交
            </button>
          )}
          {cur.status === 'draft' && isApplicant && (
            <>
              <button
                type="button"
                onClick={() => runAction(() => apiFetch(`/api/payments/${cur.id}/submit`, { method: 'POST' }))}
                className="btn-primary flex-1"
              >
                提交审核
              </button>
              <button
                type="button"
                onClick={() => runAction(() => apiFetch(`/api/payments/${cur.id}/void`, { method: 'POST', body: '{}' }))}
                className="btn-ghost"
              >
                作废
              </button>
            </>
          )}
          {cur.status === 'pending_payment' && isFinance && (
            <>
              <button
                type="button"
                onClick={() => {
                  setErr('');
                  setVouchers([]);
                  setPayRemark('');
                  setPaidModal(true);
                }}
                className="btn-primary flex-1"
              >
                登记已付款并上传凭证
              </button>
              <button
                type="button"
                onClick={() => runAction(() => apiFetch(`/api/payments/${cur.id}/void`, { method: 'POST', body: JSON.stringify({ reason: '财务取消打款' }) }))}
                className="btn-ghost"
              >
                作废
              </button>
            </>
          )}
          {cur.status === 'paid' && (
            <button
              type="button"
              onClick={() => setVoucherInspect(cur)}
              className="w-full py-2.5 text-xs font-medium rounded-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-85"
              style={{ background: 'var(--c-pos-soft)', color: 'var(--c-pos)' }}
            >
              <Eye size={14} strokeWidth={1.6} />
              <span>已付款计入成本 · 点击查看单笔凭证明细</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)', letterSpacing: '-0.02em' }}>
          付款审核与流水
        </h1>
        <div className="flex items-center gap-2">
          <a href="/api/excel/export/payments" className="btn-ghost">
            <Download size={15} strokeWidth={1.5} />
            <span>导出明细</span>
          </a>
        </div>
      </div>

      {/* Style 4A Sliding Segmented Tabs */}
      <SegmentedTabs
        value={statusTab}
        onChange={(next) => {
          setStatusTab(next);
          setSelectedId(null);
        }}
        items={[
          { key: 'pending_review', label: '待审核', count: counts.pending_review || 0 },
          { key: 'pending_payment', label: '待付款', count: counts.pending_payment || 0 },
          { key: 'draft', label: '待提交/驳回', count: counts.draft || 0 },
          { key: 'paid', label: '已付款', count: counts.paid || 0 },
          { key: 'all', label: '全部单据' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 surface-card overflow-hidden">
          <div className="data-table-wrap" tabIndex={0} role="region" aria-label="付款申请列表">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">单据与项目</th>
                  <th scope="col">收款方与渠道</th>
                  <th scope="col" style={{ textAlign: 'right' }}>申请金额</th>
                  <th scope="col">申请人</th>
                  <th scope="col">状态</th>
                  <th scope="col" style={{ textAlign: 'right' }}>凭证</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>加载中...</td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>当前状态暂无付款申请</td>
                  </tr>
                ) : (
                  items.map((p) => {
                    const active = current?.id === p.id;
                    const st = PAYMENT_STATUS_META[p.status] || PAYMENT_STATUS_META.draft;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setErr('');
                          setSelectedId(p.id);
                        }}
                        className="cursor-pointer"
                        style={active ? { background: 'var(--c-primary-soft)' } : undefined}
                      >
                        <td>
                          <div className="font-medium">{p.project?.name || `项目 #${p.project_id}`}</div>
                          <div className="text-[11px] mono mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                            {p.request_no}
                          </div>
                        </td>
                        <td>
                          <div>{p.supplier_name_snapshot}</div>
                          <div className="text-xs mt-0.5" style={{ color: Number(p.channel_fee_rate_snapshot) > 0 ? 'var(--c-warn)' : 'var(--c-text-3)' }}>
                            {p.channel_name_snapshot}
                          </div>
                        </td>
                        <td className="num font-medium" style={{ textAlign: 'right' }}>
                          {fmtMoney(p.amount)}
                        </td>
                        <td>
                          <div>{p.applicant?.real_name}</div>
                          <div className="text-[11px] num mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                            {fmtDate(p.submitted_at || p.created_at)}
                          </div>
                        </td>
                        <td>
                          <StatusPill label={st.label} tone={st.tone} />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(p.id);
                              setVoucherInspect(p);
                            }}
                            className="inline-flex items-center gap-1 text-xs cursor-pointer hover:underline"
                            style={{ color: 'var(--c-primary)' }}
                          >
                            <Eye size={13} strokeWidth={1.5} />
                            <span>明细</span>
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

        <div className="lg:col-span-5">
          {current ? (
            renderDetailPanel(current)
          ) : (
            <div className="surface-card p-10 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
              点击左侧单据查看审核详情
            </div>
          )}
        </div>
      </div>

      {/* Single Payment Voucher Detail Modal (V2 Rule #7) */}
      <PaymentVoucherModal payment={voucherInspect} onClose={() => setVoucherInspect(null)} />

      {/* Reject Modal */}
      <Modal open={rejectModal} title="驳回付款申请" onClose={() => setRejectModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!current) return;
            runAction(
              () =>
                apiFetch(`/api/payments/${current.id}/reject`, {
                  method: 'POST',
                  body: JSON.stringify({ reason: rejectReason }),
                }),
              () => setRejectModal(false)
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>拒绝理由 *</label>
            <textarea
              required
              rows={3}
              className="field-input"
              placeholder="请写明驳回原因，单据将退回至申请人待提交状态"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectModal(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-danger-ghost">确认驳回</button>
          </div>
        </form>
      </Modal>

      {/* Mark Paid Modal */}
      <Modal open={paidModal} title="登记已付款与凭证" onClose={() => setPaidModal(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!current) return;
            runAction(
              () =>
                apiFetch(`/api/payments/${current.id}/mark-paid`, {
                  method: 'POST',
                  body: JSON.stringify({
                    paid_date: paidDate,
                    voucher_attachments_json: JSON.stringify(vouchers),
                    pay_remark: payRemark,
                  }),
                }),
              () => setPaidModal(false)
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>实际付款日期 *</label>
            <DatePicker value={paidDate} onChange={setPaidDate} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>付款凭证（截图或回单文件，必传）*</label>
            <FileUploader files={vouchers} onChange={setVouchers} label="上传付款凭证" />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>付款备注（选填）</label>
            <input className="field-input" value={payRemark} onChange={(e) => setPayRemark(e.target.value)} />
          </div>
          {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPaidModal(false)} className="btn-ghost">取消</button>
            <button type="submit" disabled={vouchers.length === 0} className="btn-primary">
              确认已付款
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
