import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Upload, Paperclip, ExternalLink } from 'lucide-react';
import { FileItem, DocLink } from '../types';
import { uploadFile } from '../api/client';

export type Tone = 'primary' | 'pos' | 'warn' | 'neg' | 'neutral';

export const StatusPill: React.FC<{ label: string; tone?: Tone }> = ({ label, tone = 'neutral' }) => {
  const map: Record<Tone, { bg: string; color: string; dot: string }> = {
    primary: { bg: 'var(--c-primary-soft)', color: 'var(--c-primary)', dot: 'var(--c-primary)' },
    pos: { bg: 'var(--c-pos-soft)', color: 'var(--c-pos)', dot: 'var(--c-pos)' },
    warn: { bg: 'var(--c-warn-soft)', color: 'var(--c-warn)', dot: 'var(--c-warn)' },
    neg: { bg: 'var(--c-neg-soft)', color: 'var(--c-neg)', dot: 'var(--c-neg)' },
    neutral: { bg: 'var(--c-elevated)', color: 'var(--c-text-2)', dot: 'var(--c-text-3)' },
  };
  const s = map[tone];
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium"
      style={{ background: s.bg, color: s.color, borderRadius: 'var(--r-badge)' }}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: s.dot }} />
      {label}
    </span>
  );
};

export const MoneyDisplay: React.FC<{
  value: string | number | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  color?: string;
}> = ({ value, size = 'md', color }) => {
  const n = Number(value ?? 0);
  const neg = n < 0;
  const formatted = Math.abs(Number.isNaN(n) ? 0 : n).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const cls = size === 'lg' ? 'text-2xl font-semibold' : size === 'sm' ? 'text-xs font-medium' : 'text-sm font-medium';
  return (
    <span className={`num tracking-tight ${cls}`} style={color ? { color } : undefined}>
      {neg ? '-' : ''}
      <span style={{ fontSize: '0.72em', fontWeight: 500, opacity: 0.42, marginRight: 2 }}>¥</span>
      {formatted}
    </span>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  widthClass?: string;
  children: React.ReactNode;
}> = ({ open, title, onClose, widthClass = 'max-w-lg', children }) => {
  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<'entering' | 'open' | 'closing'>('entering');
  const mountedRef = useRef(open);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (open) {
      mountedRef.current = true;
      setMounted(true);
      setPhase('entering');
      // Double rAF guarantees the browser commits initial opacity:0 before transitioning on the GPU compositor
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setPhase('open');
        });
      });
    } else if (mountedRef.current) {
      setPhase('closing');
      timer = setTimeout(() => {
        mountedRef.current = false;
        setMounted(false);
      }, 155);
    }

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (timer) clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!mounted) return null;

  return createPortal(
    <div className="modal-root" data-state={phase} role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="modal-backdrop"
        onMouseDown={() => onClose()}
      />
      <div
        className={`modal-panel w-full ${widthClass} max-h-[90vh] flex flex-col overflow-hidden`}
      >
        <div
          className="px-6 py-4 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: 'var(--c-hairline)' }}
        >
          <h3 className="text-[15px] font-semibold" style={{ color: 'var(--c-text)' }}>
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn w-8 h-8"
            style={{ color: 'var(--c-text-3)' }}
            aria-label="关闭弹窗"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
};

export const FileUploader: React.FC<{
  files: FileItem[];
  onChange: (next: FileItem[]) => void;
  label?: string;
}> = ({ files, onChange, label = '上传附件或凭证' }) => {
  const [uploading, setUploading] = React.useState(false);
  const [err, setErr] = React.useState('');

  const handleSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;
    setUploading(true);
    setErr('');
    try {
      const uploaded: FileItem[] = [];
      for (const f of Array.from(selected)) {
        const res = await uploadFile(f);
        uploaded.push(res);
      }
      onChange([...files, ...uploaded]);
    } catch (ex: any) {
      setErr(ex?.message || '上传失败');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <label className="btn-ghost inline-flex cursor-pointer">
        <Upload size={14} strokeWidth={1.5} />
        <span>{uploading ? '上传中...' : label}</span>
        <input type="file" multiple className="hidden" onChange={handleSelect} disabled={uploading} />
      </label>
      {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((f, idx) => (
            <div
              key={`${f.uuid}-${idx}`}
              className="px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-xs"
              style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
            >
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 truncate hover:underline"
                style={{ color: 'var(--c-text)' }}
              >
                <Paperclip size={13} strokeWidth={1.5} />
                <span className="truncate">{f.original_name}</span>
              </a>
              <button
                type="button"
                onClick={() => onChange(files.filter((_, i) => i !== idx))}
                className="text-xs cursor-pointer shrink-0"
                style={{ color: 'var(--c-text-3)' }}
              >
                移除
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const DocLinksEditor: React.FC<{
  links: DocLink[];
  onChange: (next: DocLink[]) => void;
}> = ({ links, onChange }) => {
  const [title, setTitle] = React.useState('');
  const [url, setUrl] = React.useState('');

  const add = () => {
    if (!url.trim()) return;
    onChange([...links, { title: title.trim() || url.trim(), url: url.trim() }]);
    setTitle('');
    setUrl('');
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <input
          className="field-input sm:col-span-5"
          placeholder="文档标题（如：结款信息表）"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="field-input sm:col-span-5"
          placeholder="在线文档链接（如腾讯文档 URL）"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="button" onClick={add} className="btn-ghost sm:col-span-2">
          添加
        </button>
      </div>
      {links.length > 0 && (
        <div className="space-y-1.5">
          {links.map((l, idx) => (
            <div
              key={idx}
              className="px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-xs"
              style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
            >
              <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 truncate hover:underline">
                <ExternalLink size={13} strokeWidth={1.5} />
                <span className="truncate">{l.title}</span>
              </a>
              <button
                type="button"
                onClick={() => onChange(links.filter((_, i) => i !== idx))}
                className="text-xs cursor-pointer shrink-0 opacity-70 hover:opacity-100"
              >
                移除
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const PAYMENT_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  draft: { label: '待提交', tone: 'neutral' },
  pending_review: { label: '待审核', tone: 'warn' },
  pending_payment: { label: '待付款', tone: 'primary' },
  paid: { label: '已付款', tone: 'pos' },
  void: { label: '已作废', tone: 'neutral' },
};

export const RECEIPT_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  unpaid: { label: '未回款', tone: 'neutral' },
  partial: { label: '部分回款', tone: 'warn' },
  full: { label: '已全额回款', tone: 'pos' },
};

export const ROLE_LABELS: Record<string, string> = {
  sales: '业务员',
  leader: '业务组长',
  finance: '财务',
  hr: '人事',
  boss: '老板',
};
