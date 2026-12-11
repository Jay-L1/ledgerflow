import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  FileImage,
  FileText,
  Paperclip,
  Maximize2,
  X,
  Receipt,
  Calendar,
  CreditCard,
  UserCheck,
  Building2,
} from 'lucide-react';
import { FileItem, ProjectReceipt } from '../types';
import { fmtDate, parseJSON } from '../api/client';
import { Modal, MoneyDisplay, StatusPill } from './UI';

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

const INVOICE_STATUS_META: Record<string, { label: string; tone: 'neutral' | 'primary' | 'pos' }> = {
  unbilled: { label: '未开票', tone: 'neutral' },
  special_vat: { label: '已开专票', tone: 'pos' },
  normal_vat: { label: '已开普票', tone: 'primary' },
};

export interface ReceiptProjectSummary {
  id: number;
  project_code: string;
  name: string;
  customer?: { name: string; company_name?: string };
}

export const ReceiptDetailModal: React.FC<{
  receipt: ProjectReceipt | null;
  projectFallback?: ReceiptProjectSummary;
  onClose: () => void;
}> = ({ receipt, projectFallback, onClose }) => {
  const [zoomImg, setZoomImg] = useState<FileItem | null>(null);

  useEffect(() => {
    setZoomImg(null);
  }, [receipt?.id]);

  useEffect(() => {
    if (!zoomImg) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomImg(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomImg]);

  if (!receipt) return null;

  const projectInfo = receipt.project || projectFallback;
  const invMeta = INVOICE_STATUS_META[receipt.invoice_status] || INVOICE_STATUS_META.unbilled;
  const voucherFiles = parseJSON<FileItem[]>(receipt.voucher_attachments_json, []);
  const invoiceFiles = parseJSON<FileItem[]>(receipt.invoice_attachments_json, []);

  const renderFileCards = (files: FileItem[], emptyText: string) => {
    if (files.length === 0) {
      return (
        <div
          className="px-3.5 py-3 rounded-[10px] text-xs"
          style={{ background: 'var(--c-elevated)', color: 'var(--c-text-3)' }}
        >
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
              key={`${f.uuid || f.url}-${i}`}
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
                    放大
                  </span>
                </button>
              ) : (
                <div
                  className="h-24 flex flex-col items-center justify-center gap-1"
                  style={{ background: 'var(--c-bg)', color: 'var(--c-text-3)' }}
                >
                  <FileText size={20} strokeWidth={1.5} />
                  <span className="text-[11px]">回款凭证文件</span>
                </div>
              )}
              <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 truncate" style={{ color: 'var(--c-text)' }}>
                  {isImg ? <FileImage size={13} strokeWidth={1.5} /> : <Paperclip size={13} strokeWidth={1.5} />}
                  <span className="truncate" title={f.original_name}>
                    {f.original_name}
                  </span>
                </span>
                <div className="flex items-center gap-2.5 shrink-0">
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

  return (
    <>
      <Modal
        open={!!receipt}
        title={`回款凭证明细 · #${receipt.id}`}
        onClose={onClose}
        widthClass="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          {/* Top Hero Strip */}
          <div
            className="p-4 rounded-[12px] flex flex-wrap items-center justify-between gap-4"
            style={{ background: 'var(--c-elevated)' }}
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="mono text-xs font-semibold" style={{ color: 'var(--c-text)' }}>
                  REC-{String(receipt.id).padStart(5, '0')}
                </span>
                <StatusPill label={invMeta.label} tone={invMeta.tone} />
                <span
                  className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium"
                  style={{ background: 'var(--c-surface)', color: 'var(--c-text-2)' }}
                >
                  {receipt.receipt_method}
                </span>
              </div>
              {projectInfo ? (
                <div className="text-[15px] font-semibold truncate" style={{ color: 'var(--c-text)' }}>
                  <Link
                    to={`/projects/${projectInfo.id}`}
                    onClick={onClose}
                    className="hover:underline"
                    style={{ color: 'var(--c-text)' }}
                  >
                    {projectInfo.name}
                  </Link>
                  <span className="ml-2 mono text-xs font-normal" style={{ color: 'var(--c-text-3)' }}>
                    {projectInfo.project_code}
                  </span>
                </div>
              ) : (
                <div className="text-[15px] font-semibold" style={{ color: 'var(--c-text)' }}>
                  项目 #{receipt.project_id}
                </div>
              )}
              {projectInfo?.customer?.name && (
                <div className="inline-flex items-center gap-1.5" style={{ color: 'var(--c-text-2)' }}>
                  <Building2 size={12} strokeWidth={1.6} style={{ color: 'var(--c-text-3)' }} />
                  <span>
                    客户：{projectInfo.customer.name}
                    {projectInfo.customer.company_name ? `（${projectInfo.customer.company_name}）` : ''}
                  </span>
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div style={{ color: 'var(--c-text-3)' }}>回款金额</div>
              <MoneyDisplay value={receipt.amount} size="lg" color="var(--c-pos)" />
              <div className="mt-0.5 num" style={{ color: 'var(--c-text-3)' }}>
                收款日期 {fmtDate(receipt.received_at)}
              </div>
            </div>
          </div>

          {/* 4-Card Metadata Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
              <div className="inline-flex items-center gap-1" style={{ color: 'var(--c-text-3)' }}>
                <Calendar size={12} strokeWidth={1.6} />
                <span>收款日期</span>
              </div>
              <div className="mt-1 font-medium num" style={{ color: 'var(--c-text)' }}>
                {fmtDate(receipt.received_at)}
              </div>
            </div>

            <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
              <div className="inline-flex items-center gap-1" style={{ color: 'var(--c-text-3)' }}>
                <CreditCard size={12} strokeWidth={1.6} />
                <span>收款方式</span>
              </div>
              <div className="mt-1 font-medium" style={{ color: 'var(--c-text)' }}>
                {receipt.receipt_method}
              </div>
            </div>

            <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
              <div className="inline-flex items-center gap-1" style={{ color: 'var(--c-text-3)' }}>
                <Receipt size={12} strokeWidth={1.6} />
                <span>开票状态</span>
              </div>
              <div className="mt-1 font-medium truncate" style={{ color: 'var(--c-text)' }}>
                {invMeta.label}
              </div>
            </div>

            <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
              <div className="inline-flex items-center gap-1" style={{ color: 'var(--c-text-3)' }}>
                <UserCheck size={12} strokeWidth={1.6} />
                <span>经办 / 登记</span>
              </div>
              <div className="mt-1 font-medium truncate" style={{ color: 'var(--c-text)' }}>
                {receipt.operator?.real_name || '—'}
                {receipt.created_at ? (
                  <span className="ml-1 font-normal num text-[11px]" style={{ color: 'var(--c-text-3)' }}>
                    · {fmtDate(receipt.created_at)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Invoice Number & Remark Details */}
          <div className="p-3.5 rounded-[12px] space-y-2" style={{ background: 'var(--c-elevated)' }}>
            <div className="font-semibold" style={{ color: 'var(--c-text-2)' }}>
              开票留档与备注
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
              <div>
                <span style={{ color: 'var(--c-text-3)' }}>开票类型：</span>
                <span style={{ color: 'var(--c-text)' }}>{invMeta.label}</span>
              </div>
              {receipt.invoice_status !== 'unbilled' && (
                <div>
                  <span style={{ color: 'var(--c-text-3)' }}>发票号码：</span>
                  <span className="mono font-medium" style={{ color: 'var(--c-text)' }}>
                    {receipt.invoice_no || '未填写'}
                  </span>
                </div>
              )}
            </div>
            <div
              className="pt-2 border-t leading-relaxed"
              style={{ borderColor: 'var(--c-hairline)', color: receipt.remark ? 'var(--c-text)' : 'var(--c-text-3)' }}
            >
              <span style={{ color: 'var(--c-text-3)' }}>回款备注：</span>
              {receipt.remark || '未填写备注'}
            </div>
          </div>

          {/* Receipt Voucher Attachments */}
          <div className="space-y-2">
            <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
              回款凭证 / 银行回单（{voucherFiles.length}）
            </div>
            {renderFileCards(voucherFiles, '尚未上传回款凭证')}
          </div>

          {/* Invoice Attachments (shown if present) */}
          {invoiceFiles.length > 0 && (
            <div className="space-y-2">
              <div className="font-semibold" style={{ color: 'var(--c-text)' }}>
                发票留档附件（{invoiceFiles.length}）
              </div>
              {renderFileCards(invoiceFiles, '暂无发票附件')}
            </div>
          )}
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
