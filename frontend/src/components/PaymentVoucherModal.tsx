import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Paperclip,
  Maximize2,
  X,
} from 'lucide-react';
import { FileItem, PaymentRequest } from '../types';
import { fmtDate, parseJSON } from '../api/client';
import { Modal, MoneyDisplay, PAYMENT_STATUS_META, StatusPill } from './UI';

function isImageFile(f: FileItem): boolean {
  const mime = (f.mime_type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.original_name || '');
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
}> = ({ payment, onClose }) => {
  const [zoomImg, setZoomImg] = useState<FileItem | null>(null);

  if (!payment) return null;

  const st = PAYMENT_STATUS_META[payment.status] || { label: payment.status, tone: 'neutral' as const };
  const applyFiles = parseJSON<FileItem[]>(payment.apply_attachments_json, []);
  const voucherFiles = parseJSON<FileItem[]>(payment.voucher_attachments_json, []);
  const docLinks = parseJSON<{ title: string; url: string }[]>(payment.doc_links_json, []);

  const renderFileCards = (files: FileItem[], emptyText: string) => {
    if (files.length === 0) {
      return (
        <div className="p-3 rounded-[10px] text-xs" style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}>
          {emptyText}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  className="relative h-36 w-full overflow-hidden flex items-center justify-center cursor-pointer group"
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
                    放大查看
                  </span>
                </button>
              ) : (
                <div
                  className="h-24 flex flex-col items-center justify-center gap-1.5"
                  style={{ background: 'var(--c-bg)', color: 'var(--c-text-3)' }}
                >
                  <FileText size={22} strokeWidth={1.5} />
                  <span className="text-[11px]">凭证文件</span>
                </div>
              )}
              <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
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
                    href={`${f.url}?download=1`}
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

  return (
    <>
      <Modal open={!!payment} title={`付款单凭证明细 · ${payment.request_no}`} onClose={onClose} widthClass="max-w-2xl">
        <div className="space-y-5 text-xs">
          {/* Summary Banner */}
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
              <div className="text-sm font-semibold" style={{ color: 'var(--c-text)' }}>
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
            <div className="text-right">
              <div style={{ color: 'var(--c-text-3)' }}>付款金额</div>
              <MoneyDisplay value={payment.amount} size="lg" />
              {Number(payment.flex_fee_amount) > 0 && (
                <div className="mt-0.5 num" style={{ color: 'var(--c-warn)' }}>
                  含灵活就业手续费 ¥{Number(payment.flex_fee_amount).toFixed(2)}
                </div>
              )}
            </div>
          </div>

          {/* Key Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
              <div style={{ color: 'var(--c-text-3)' }}>供应商 / 收款方</div>
              <div className="mt-1 font-medium" style={{ color: 'var(--c-text)' }}>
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
              <div className="mt-1 font-medium num" style={{ color: 'var(--c-text)' }}>
                {payment.applicant?.real_name || '—'} · {payment.paid_date ? fmtDate(payment.paid_date) : '未打款'}
              </div>
            </div>
          </div>

          {/* Beneficiary Account Details */}
          <div className="p-3.5 rounded-[12px] space-y-1.5" style={{ background: 'var(--c-elevated)' }}>
            <div className="font-medium" style={{ color: 'var(--c-text-2)' }}>
              收款账户信息
            </div>
            {payment.payment_account?.bank_name || payment.payment_account?.bank_account_no ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div>
                  <span style={{ color: 'var(--c-text-3)' }}>收款人全称：</span>
                  <span style={{ color: 'var(--c-text)' }}>{payment.payment_account.payee_name || '—'}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--c-text-3)' }}>开户行：</span>
                  <span style={{ color: 'var(--c-text)' }}>{payment.payment_account.bank_name || '—'}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--c-text-3)' }}>银行账号：</span>
                  <span className="mono" style={{ color: 'var(--c-text)' }}>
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
              <div className="pt-1" style={{ color: 'var(--c-text-2)' }}>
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

          {/* Payment Vouchers (OSS) */}
          <div className="space-y-2">
            <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
              财务付款回单 / 凭证（{voucherFiles.length}）
            </div>
            {renderFileCards(voucherFiles, '尚未上传财务打款凭证')}
          </div>

          {/* Apply Attachments (OSS) */}
          <div className="space-y-2">
            <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
              申请辅助附件（{applyFiles.length}）
            </div>
            {renderFileCards(applyFiles, '未上传申请附件')}
          </div>

          {/* Online Doc Links */}
          {docLinks.length > 0 && (
            <div className="space-y-2">
              <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
                关联在线结款文档（{docLinks.length}）
              </div>
              <div className="flex flex-wrap gap-2">
                {docLinks.map((d, i) => (
                  <a
                    key={i}
                    href={d.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-[8px] inline-flex items-center gap-1.5 hover:underline"
                    style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
                  >
                    <ExternalLink size={12} strokeWidth={1.5} />
                    {d.title}
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Approval Timeline */}
          {payment.approval_logs && payment.approval_logs.length > 0 && (
            <div className="space-y-2">
              <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
                审批与打款轨迹
              </div>
              <div className="space-y-1.5">
                {payment.approval_logs.map((log) => (
                  <div
                    key={log.id}
                    className="px-3 py-2 rounded-[8px] flex items-center justify-between gap-2"
                    style={{ background: 'var(--c-elevated)' }}
                  >
                    <div className="min-w-0">
                      <span className="font-medium" style={{ color: 'var(--c-text)' }}>
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="mx-1.5" style={{ color: 'var(--c-text-3)' }}>
                        · {log.operator?.real_name || '系统'}
                      </span>
                      {log.comment && <span style={{ color: 'var(--c-text-2)' }}>{log.comment}</span>}
                    </div>
                    <span className="num text-[11px] shrink-0" style={{ color: 'var(--c-text-3)' }}>
                      {fmtDate(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Lightbox for zoomed voucher image */}
      {zoomImg && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-6 anim-backdrop"
          style={{ background: 'rgba(10, 14, 22, 0.82)', backdropFilter: 'blur(4px)' }}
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
