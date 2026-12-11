import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface MultiSelectProps {
  values: string[];
  onChange: (next: string[]) => void;
  options: MultiSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  emptyText?: string;
  disabled?: boolean;
}

/**
 * Style 3C: Combobox Tag Selector + Dropdown Checklist
 */
export const MultiSelect: React.FC<MultiSelectProps> = ({
  values,
  onChange,
  options,
  placeholder = '请选择',
  searchable,
  emptyText = '暂无可选项',
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; flip: boolean }>({
    top: 0,
    left: 0,
    width: 240,
    flip: false,
  });

  const showSearch = searchable ?? options.length >= 6;
  const chosen = useMemo(() => options.filter((o) => values.includes(o.value)), [options, values]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  const toggleVal = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = Math.min(280, options.length * 40 + (showSearch ? 46 : 16));
    const flip = spaceBelow < estHeight && rect.top > spaceBelow;
    const width = Math.max(rect.width, 200);
    const left = Math.min(rect.left, window.innerWidth - width - 12);
    setPos({
      top: flip ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(12, left),
      width,
      flip,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePos();
  }, [open, values.length, options.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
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
  }, [open]);

  return (
    <>
      <div
        ref={triggerRef}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className={`min-h-[38px] px-2.5 py-1.5 rounded-[10px] flex items-center justify-between gap-2 cursor-pointer transition-all ${
          disabled ? 'opacity-50 pointer-events-none' : ''
        }`}
        style={{
          background: 'var(--c-surface)',
          border: `1px solid ${open ? 'var(--c-primary)' : 'var(--c-hairline-strong)'}`,
          boxShadow: open ? '0 0 0 3px var(--c-primary-soft)' : 'none',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {chosen.length === 0 ? (
            <span className="text-[13px] px-0.5" style={{ color: 'var(--c-text-3)' }}>
              {placeholder}
            </span>
          ) : (
            chosen.map((opt) => (
              <span
                key={opt.value}
                className="px-2 py-0.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1"
                style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
              >
                <span>{opt.label}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleVal(opt.value);
                  }}
                  className="hover:opacity-70 cursor-pointer inline-flex items-center"
                  aria-label={`移除 ${opt.label}`}
                >
                  <X size={11} strokeWidth={2} />
                </button>
              </span>
            ))
          )}
        </div>
        <ChevronDown
          size={14}
          strokeWidth={1.6}
          className="shrink-0 transition-transform duration-150"
          style={{
            color: 'var(--c-text-3)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </div>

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
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索..."
                  className="w-full pl-7 pr-2.5 py-1.5 rounded-[8px] text-xs outline-none"
                  style={{ background: 'var(--c-elevated)', color: 'var(--c-text)' }}
                />
              </div>
            )}
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-3 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                  {emptyText}
                </div>
              ) : (
                filtered.map((opt) => {
                  const on = values.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleVal(opt.value)}
                      className="w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors hover-row"
                      style={{
                        background: on ? 'var(--c-primary-soft)' : undefined,
                        color: 'var(--c-text)',
                      }}
                    >
                      <span className="truncate">
                        <span className="font-medium">{opt.label}</span>
                        {opt.sublabel && (
                          <span style={{ color: 'var(--c-text-3)' }}> · {opt.sublabel}</span>
                        )}
                      </span>
                      <span
                        className="w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 transition-colors"
                        style={{
                          background: on ? 'var(--c-primary)' : 'transparent',
                          border: `1.5px solid ${on ? 'var(--c-primary)' : 'var(--c-text-3)'}`,
                          color: '#FFFFFF',
                        }}
                      >
                        {on && <Check size={11} strokeWidth={2.4} />}
                      </span>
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
