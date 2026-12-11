import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  Download,
  FileImage,
  FileText,
  Paperclip,
  Maximize2,
  X,
  Clock,
  ShieldCheck,
  CreditCard,
} from 'lucide-react';
import { FileItem, PaymentRequest } from '../types';
import { apiFetch, fmtDate, parseJSON } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { FileUploader, Modal, MoneyDisplay, PAYMENT_STATUS_META, StatusPill } from './UI';
import { DatePicker } from './DatePicker';

function isImageFile(f: FileItem): boolean {
  const mime = (f.mime_type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.original_name || '');
}

function getDownloadHref(f: FileItem): string {
  if (f.download_url) return f.download_url;
  if (f.uuid) return `/api/files/${f.uuid}?download=1`;
  return f.url;
}

const ACTION_LABELS: Record<string, string> = {
  submit: '提交审核',
  withdraw: '撤回修改',
  approve: '审核通过',
  reject: '财务驳回',
  mark_paid: '登记已付款',
  void: '作废单据',
};

export const PaymentVoucherModal: React.FC<{
  payment: PaymentRequest | null;
  onClose: () => void;
  onUpdated?: () => void | Promise<void>;
}> = ({ payment, onClose, onUpdated }) => {
  const { hasRole } = useAuth();
  const [zoomImg, setZoomImg] = useState<FileItem | null>(null);

  // Inline finance review state (pending_review)
  const [reviewComment, setReviewComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  // Inline mark-paid state (pending_payment)
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRemark, setPayRemark] = useState('');
  const [payVouchers, setPayVouchers] = useState<FileItem[]>([]);

  useEffect(() => {
    setReviewComment('');
    setErr('');
    setSubmitting(false);
    setPaidDate(new Date().toISOString().slice(0, 10));
    setPayRemark('');
    setPayVouchers([]);
  }, [payment?.id, payment?.status]);

  if (!payment) return null;

  const canAudit = hasRole('finance', 'boss');
  const showReviewPanel = canAudit && payment.status === 'pending_review';
  const showPayPanel = canAudit && payment.status === 'pending_payment';

  const st = PAYMENT_STATUS_META[payment.status] || { label: payment.status, tone: 'neutral' as const };
  const applyFiles = parseJSON<FileItem[]>(payment.apply_attachments_json, []);
  const voucherFiles = parseJSON<FileItem[]>(payment.voucher_attachments_json, []);

  const handleApprove = async () => {
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch(`/api/payments/${payment.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ comment: reviewComment.trim() }),
      });
      await onUpdated?.();
      onClose();
    } catch (ex: any) {
      setErr(ex?.message || '审核通过失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!reviewComment.trim()) {
      setErr('驳回时请填写拒绝理由');
      return;
    }
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch(`/api/payments/${payment.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: reviewComment.trim() }),
      });
      await onUpdated?.();
      onClose();
    } catch (ex: any) {
      setErr(ex?.message || '驳回失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payVouchers.length === 0) {
      setErr('请至少上传一张付款凭证截图或回单文件');
      return;
    }
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch(`/api/payments/${payment.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({
          paid_date: paidDate,
          pay_remark: payRemark.trim(),
          voucher_attachments_json: JSON.stringify(payVouchers),
        }),
      });
      await onUpdated?.();
      onClose();
    } catch (ex: any) {
      setErr(ex?.message || '登记打款失败');
    } finally {
      setSubmitting(false);
    }
  };

  const renderFileCards = (files: FileItem[], emptyText: string) => {
    if (files.length === 0) {
      return (
        <div className="px-3 py-2.5 rounded-[10px] text-xs" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}>
          {emptyText}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {files.map((f, i) => {
          const isImg = isImageFile(f);
          return (
            <div
              key={`${f.uuid}-${i}`}
              className="rounded-[12px] overflow-hidden border flex flex-col"
              style={{ borderColor: 'var(--c-hairline-strong)', background: 'var(--c-elevated)' }}
            >
              {isImg ? (
                <button
                  type="button"
                  onClick={() => setZoomImg(f)}
                  className="relative h-32 w-full overflow-hidden flex items-center justify-center cursor-pointer group"
                  style={{ background: 'var(--c-bg)' }}
                >
                  <img
                    src={f.url}
                    alt={f.original_name}
                    className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span
                    className="absolute right-2 top-2 px-2 py-1 rounded-[6px] text-[11px] inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ background: 'rgba(15, 23, 42, 0.72)', color: '#FFFFFF' }}
                  >
                    <Maximize2 size={11} strokeWidth={1.6} />
                    放大
                  </span>
                </button>
              ) : (
                <div
                  className="h-20 flex flex-col items-center justify-center gap-1"
                  style={{ background: 'var(--c-bg)', color: 'var(--c-text-3)' }}
                >
                  <FileText size={20} strokeWidth={1.5} />
                  <span className="text-[11px]">凭证文件</span>
                </div>
              )}
              <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 truncate" style={{ color: 'var(--c-text)' }}>
                  {isImg ? <FileImage size={13} strokeWidth={1.5} /> : <Paperclip size={13} strokeWidth={1.5} />}
                  <span className="truncate" title={f.original_name}>
                    {f.original_name}
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] hover:underline"
                    style={{ color: 'var(--c-primary)' }}
                  >
                    打开
                  </a>
                  <a
                    href={getDownloadHref(f)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-[11px] hover:underline"
                    style={{ color: 'var(--c-text-2)' }}
                  >
                    <Download size={12} strokeWidth={1.5} />
                    下载
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const modalTitle = showReviewPanel
    ? `付款单审核与凭证明细 · ${payment.request_no}`
    : showPayPanel
    ? `待付款登记与凭证明细 · ${payment.request_no}`
    : `付款单凭证明细 · ${payment.request_no}`;

  return (
    <>
      <Modal open={!!payment} title={modalTitle} onClose={onClose} widthClass="max-w-4xl">
        <div className="space-y-4 text-xs">
          {/* Top Hero Strip */}
          <div
            className="p-4 rounded-[12px] flex flex-wrap items-center justify-between gap-4"
            style={{ background: 'var(--c-elevated)' }}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="mono text-xs font-semibold" style={{ color: 'var(--c-text)' }}>
                  {payment.request_no}
                </span>
                <StatusPill label={st.label} tone={st.tone} />
              </div>
              <div className="text-[15px] font-semibold" style={{ color: 'var(--c-text)' }}>
                {payment.purpose}
              </div>
              {payment.project && (
                <div style={{ color: 'var(--c-text-2)' }}>
                  所属项目：
                  <Link
                    to={`/projects/${payment.project_id}`}
                    onClick={onClose}
                    className="hover:underline"
                    style={{ color: 'var(--c-primary)' }}
                  >
                    {payment.project.name}（{payment.project.project_code}）
                  </Link>
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div style={{ color: 'var(--c-text-3)' }}>申请付款金额</div>
              <MoneyDisplay value={payment.amount} size="lg" />
              {Number(payment.flex_fee_amount) > 0 && (
                <div className="mt-0.5 num" style={{ color: 'var(--c-warn)' }}>
                  含灵活就业手续费 ¥{Number(payment.flex_fee_amount).toFixed(2)}
                </div>
              )}
            </div>
          </div>

          {/* Balanced 2-Column Body: Left = Info & Vouchers, Right = Audit Action & Timeline */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Left Column (7 cols): Metadata, Beneficiary Account & OSS Files */}
            <div className="md:col-span-7 space-y-4">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>供应商 / 收款方</div>
                  <div className="mt-1 font-medium truncate" style={{ color: 'var(--c-text)' }} title={payment.supplier_name_snapshot}>
                    {payment.supplier_name_snapshot}
                  </div>
                </div>
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>付款渠道</div>
                  <div className="mt-1 font-medium" style={{ color: 'var(--c-text)' }}>
                    {payment.channel_name_snapshot}
                  </div>
                </div>
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>申请人 / 实付日期</div>
                  <div className="mt-1 font-medium num truncate" style={{ color: 'var(--c-text)' }}>
                    {payment.applicant?.real_name || '—'} · {payment.paid_date ? fmtDate(payment.paid_date) : '未打款'}
                  </div>
                </div>
              </div>

              {/* Beneficiary Account Details */}
              <div className="p-3.5 rounded-[12px] space-y-1.5" style={{ background: 'var(--c-elevated)' }}>
                <div className="font-semibold" style={{ color: 'var(--c-text-2)' }}>
                  收款账户信息
                </div>
                {payment.payment_account?.bank_name || payment.payment_account?.bank_account_no ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-0.5">
                    <div>
                      <span style={{ color: 'var(--c-text-3)' }}>收款人全称：</span>
                      <span style={{ color: 'var(--c-text)' }}>{payment.payment_account.payee_name || '—'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--c-text-3)' }}>开户行：</span>
                      <span style={{ color: 'var(--c-text)' }}>{payment.payment_account.bank_name || '—'}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span style={{ color: 'var(--c-text-3)' }}>银行账号：</span>
                      <span className="mono font-medium" style={{ color: 'var(--c-text)' }}>
                        {payment.payment_account.bank_account_no || '—'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div style={{ color: 'var(--c-text)' }}>
                    {payment.account_info_snapshot || '未填写账户详情'}
                  </div>
                )}
                {payment.remark && (
                  <div className="pt-1.5 border-t" style={{ borderColor: 'var(--c-hairline)', color: 'var(--c-text-2)' }}>
                    申请备注：{payment.remark}
                  </div>
                )}
                {payment.pay_remark && (
                  <div style={{ color: 'var(--c-pos)' }}>财务打款备注：{payment.pay_remark}</div>
                )}
                {payment.reject_reason && (
                  <div style={{ color: 'var(--c-neg)' }}>驳回原因：{payment.reject_reason}</div>
                )}
              </div>

              {/* Apply Attachments */}
              <div className="space-y-2">
                <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
                  申请辅助附件（{applyFiles.length}）
                </div>
                {renderFileCards(applyFiles, '未上传申请附件')}
              </div>

              {/* Payment Vouchers */}
              <div className="space-y-2">
                <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
                  财务付款回单 / 凭证（{voucherFiles.length}）
                </div>
                {renderFileCards(voucherFiles, '尚未上传财务打款凭证')}
              </div>
            </div>

            {/* Right Column (5 cols): Inline Audit / Mark-Paid Action Panel + Timeline */}
            <div className="md:col-span-5 space-y-4">
              {showReviewPanel && (
                <div
                  className="p-4 rounded-[12px] space-y-3 border"
                  style={{
                    background: 'var(--c-sidebar)',
                    borderColor: 'var(--c-hairline-strong)',
                  }}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[13px]" style={{ color: 'var(--c-text)' }}>
                    <ShieldCheck size={15} strokeWidth={1.7} style={{ color: 'var(--c-primary)' }} />
                    <span>财务审核操作</span>
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1.5" style={{ color: 'var(--c-text-3)' }}>
                      审核意见（通过选填，驳回必填）
                    </label>
                    <textarea
                      rows={3}
                      className="field-input"
                      placeholder="填写审核意见或驳回原因..."
                      value={reviewComment}
                      onChange={(e) => {
                        setReviewComment(e.target.value);
                        if (err) setErr('');
                      }}
                    />
                  </div>
                  {err && (
                    <div className="text-xs px-2.5 py-1.5 rounded-[8px]" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
                      {err}
                    </div>
                  )}
                  <div className="flex flex-col gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleApprove}
                      className="btn-primary w-full"
                    >
                      <CheckCircle2 size={14} strokeWidth={1.7} />
                      <span>{submitting ? '处理中...' : '审核通过，进入待付款'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleReject}
                      className="btn-danger-ghost w-full"
                    >
                      <XCircle size={14} strokeWidth={1.7} />
                      <span>驳回申请</span>
                    </button>
                  </div>
                </div>
              )}

              {showPayPanel && (
                <form
                  onSubmit={handleMarkPaid}
                  className="p-4 rounded-[12px] space-y-3 border"
                  style={{
                    background: 'var(--c-sidebar)',
                    borderColor: 'var(--c-hairline-strong)',
                  }}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[13px]" style={{ color: 'var(--c-text)' }}>
                    <CreditCard size={15} strokeWidth={1.7} style={{ color: 'var(--c-pos)' }} />
                    <span>登记已付款与凭证</span>
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                      实际付款日期 *
                    </label>
                    <DatePicker value={paidDate} onChange={setPaidDate} />
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                      付款凭证（截图或回单，必传）*
                    </label>
                    <FileUploader files={payVouchers} onChange={setPayVouchers} label="上传付款凭证" />
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--c-text-3)' }}>
                      打款备注（选填）
                    </label>
                    <input
                      className="field-input"
                      placeholder="选填"
                      value={payRemark}
                      onChange={(e) => setPayRemark(e.target.value)}
                    />
                  </div>
                  {err && (
                    <div className="text-xs px-2.5 py-1.5 rounded-[8px]" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
                      {err}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={submitting || payVouchers.length === 0}
                    className="btn-primary w-full"
                  >
                    <CheckCircle2 size={14} strokeWidth={1.7} />
                    <span>{submitting ? '提交中...' : '确认已付款'}</span>
                  </button>
                </form>
              )}

              {/* Approval & Payment Timeline */}
              <div className="p-4 rounded-[12px] space-y-3" style={{ background: 'var(--c-elevated)' }}>
                <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--c-text)' }}>
                  <Clock size={13} strokeWidth={1.6} style={{ color: 'var(--c-text-3)' }} />
                  <span>审批与打款轨迹</span>
                </div>
                {payment.approval_logs && payment.approval_logs.length > 0 ? (
                  <div className="relative pl-4 space-y-3">
                    <div
                      className="absolute left-[5px] top-1.5 bottom-1.5 w-px"
                      style={{ background: 'var(--c-hairline-strong)' }}
                    />
                    {payment.approval_logs.map((log, idx) => (
                      <div key={log.id} className="relative">
                        <span
                          className="absolute -left-4 top-1.5 w-2.5 h-2.5 rounded-full border-2"
                          style={{
                            background: idx === payment.approval_logs!.length - 1 ? 'var(--c-primary)' : 'var(--c-surface)',
                            borderColor: idx === payment.approval_logs!.length - 1 ? 'var(--c-primary)' : 'var(--c-text-3)',
                          }}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium" style={{ color: 'var(--c-text)' }}>
                            {ACTION_LABELS[log.action] || log.action}
                            <span className="font-normal ml-1.5" style={{ color: 'var(--c-text-3)' }}>
                              · {log.operator?.real_name || '系统'}
                            </span>
                          </span>
                          <span className="num text-[11px] shrink-0" style={{ color: 'var(--c-text-3)' }}>
                            {fmtDate(log.created_at)}
                          </span>
                        </div>
                        {log.comment && (
                          <div className="mt-0.5 leading-relaxed" style={{ color: 'var(--c-text-2)' }}>
                            {log.comment}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs" style={{ color: 'var(--c-text-3)' }}>
                    暂无流转记录
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* Lightbox for zoomed voucher image */}
      {zoomImg && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-6 anim-backdrop"
          style={{ background: 'rgba(10, 14, 22, 0.86)' }}
          onClick={() => setZoomImg(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImg(null)}
            className="fixed top-5 right-5 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
            style={{ background: 'rgba(255,255,255,0.14)', color: '#FFFFFF' }}
            aria-label="关闭大图预览"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
          <img
            src={zoomImg.url}
            alt={zoomImg.original_name}
            className="max-w-full max-h-[88vh] rounded-[12px] shadow-2xl anim-modal"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
};
