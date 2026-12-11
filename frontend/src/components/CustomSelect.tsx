import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Style 1B (Two-line rich menu) + Style 1A (Inline keyword search)
 * Rendered via Portal so it never clips inside scrollable modals or tables.
 */
export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '请选择',
  searchable,
  searchPlaceholder = '输入关键词筛选...',
  disabled = false,
  className = '',
  size = 'md',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; flip: boolean }>({
    top: 0,
    left: 0,
    width: 220,
    flip: false,
  });

  const showSearch = searchable ?? options.length >= 5;

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.description && o.description.toLowerCase().includes(q))
    );
  }, [options, query]);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = Math.min(300, options.length * 46 + (showSearch ? 48 : 16));
    const flip = spaceBelow < estHeight && rect.top > spaceBelow;
    const width = Math.max(rect.width, 180);
    const left = Math.min(rect.left, window.innerWidth - width - 12);
    setPos({
      top: flip ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(12, left),
      width,
      flip,
    });
  };

  useLayoutEffect(() => {
    if (open) {
      updatePos();
    }
  }, [open, options.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (showSearch) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePos();

    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, showSearch]);

  const padCls = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-[13px]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full ${padCls} rounded-[10px] flex items-center justify-between gap-2 text-left cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
        style={{
          background: 'var(--c-surface)',
          color: selected ? 'var(--c-text)' : 'var(--c-text-3)',
          border: `1px solid ${open ? 'var(--c-primary)' : 'var(--c-hairline-strong)'}`,
          boxShadow: open ? '0 0 0 3px var(--c-primary-soft)' : 'none',
        }}
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          size={14}
          strokeWidth={1.6}
          className="shrink-0 transition-transform duration-150"
          style={{
            color: 'var(--c-text-3)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="pop-panel fixed z-[90] p-1.5 space-y-1"
            style={{
              top: pos.top,
              left: pos.left,
              width: pos.width,
              transform: pos.flip ? 'translateY(-100%)' : undefined,
            }}
          >
            {showSearch && (
              <div className="relative">
                <Search
                  size={13}
                  strokeWidth={1.5}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--c-text-3)' }}
                />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full pl-7 pr-2.5 py-1.5 rounded-[8px] text-xs outline-none"
                  style={{ background: 'var(--c-elevated)', color: 'var(--c-text)' }}
                />
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-0.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                  无匹配选项
                </div>
              ) : (
                filtered.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={opt.disabled}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-[8px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors hover-row disabled:opacity-45 disabled:cursor-not-allowed"
                      style={{
                        background: active ? 'var(--c-elevated)' : undefined,
                      }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-xs font-medium truncate"
                          style={{ color: active ? 'var(--c-primary)' : 'var(--c-text)' }}
                        >
                          {opt.label}
                        </div>
                        {opt.description && (
                          <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--c-text-3)' }}>
                            {opt.description}
                          </div>
                        )}
                      </div>
                      {active && (
                        <Check size={14} strokeWidth={2.2} className="shrink-0" style={{ color: 'var(--c-primary)' }} />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
