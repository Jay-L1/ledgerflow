import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  className?: string;
}

function fmtYMD(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseYMD(v: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
}

/**
 * Style 2A: Mist Azure Minimal Calendar + Quick Footer Bar (今天 / 本月初 / 关闭)
 */
export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  placeholder = '选择日期',
  allowClear = false,
  disabled = false,
  className = '',
}) => {
  const now = useMemo(() => new Date(), []);
  const todayStr = fmtYMD(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStartStr = fmtYMD(now.getFullYear(), now.getMonth(), 1);

  const parsed = parseYMD(value);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed?.y ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.m ?? now.getMonth());

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; flip: boolean }>({ top: 0, left: 0, flip: false });

  useEffect(() => {
    if (open) {
      const p = parseYMD(value);
      if (p) {
        setViewYear(p.y);
        setViewMonth(p.m);
      }
    }
  }, [open, value]);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelW = 288;
    const panelH = 325;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flip = spaceBelow < panelH && rect.top > spaceBelow;
    const left = Math.min(rect.left, window.innerWidth - panelW - 12);
    setPos({
      top: flip ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(12, left),
      flip,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePos();
  }, [open]);

  useEffect(() => {
    if (!open) return;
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

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const days = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-2 text-[13px] num cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
        style={{
          background: 'var(--c-surface)',
          color: value ? 'var(--c-text)' : 'var(--c-text-3)',
          border: `1px solid ${open ? 'var(--c-primary)' : 'var(--c-hairline-strong)'}`,
          boxShadow: open ? '0 0 0 3px var(--c-primary-soft)' : 'none',
        }}
      >
        <span className="truncate">{value || placeholder}</span>
        <Calendar size={14} strokeWidth={1.6} className="shrink-0" style={{ color: 'var(--c-text-3)' }} />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="pop-panel fixed z-[90] w-72 p-3.5 space-y-3"
            style={{
              top: pos.top,
              left: pos.left,
              transform: pos.flip ? 'translateY(-100%)' : undefined,
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-0.5">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y - 1)}
                  className="icon-btn w-6 h-6"
                  title="上一年"
                >
                  <ChevronsLeft size={13} strokeWidth={1.6} />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="icon-btn w-6 h-6"
                  title="上一月"
                >
                  <ChevronLeft size={13} strokeWidth={1.6} />
                </button>
              </div>
              <span className="text-xs font-semibold num" style={{ color: 'var(--c-text)' }}>
                {viewYear} 年 {viewMonth + 1} 月
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="icon-btn w-6 h-6"
                  title="下一月"
                >
                  <ChevronRight size={13} strokeWidth={1.6} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y + 1)}
                  className="icon-btn w-6 h-6"
                  title="下一年"
                >
                  <ChevronsRight size={13} strokeWidth={1.6} />
                </button>
              </div>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]" style={{ color: 'var(--c-text-3)' }}>
              <span>日</span>
              <span>一</span>
              <span>二</span>
              <span>三</span>
              <span>四</span>
              <span>五</span>
              <span>六</span>
            </div>

            {/* Day Grid */}
            <div className="grid grid-cols-7 gap-y-0.5 text-center">
              {days.map((d, idx) => {
                if (d === null) return <span key={`empty-${idx}`} />;
                const dateStr = fmtYMD(viewYear, viewMonth, d);
                const isSelected = dateStr === value;
                const isToday = dateStr === todayStr;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => {
                      onChange(dateStr);
                      setOpen(false);
                    }}
                    className={`h-8 w-8 mx-auto rounded-[8px] text-xs num cursor-pointer transition-colors flex items-center justify-center relative ${
                      !isSelected ? 'hover-row' : ''
                    }`}
                    style={{
                      background: isSelected ? 'var(--c-primary)' : undefined,
                      color: isSelected ? '#FFFFFF' : isToday ? 'var(--c-primary)' : 'var(--c-text)',
                      fontWeight: isSelected || isToday ? 600 : 400,
                    }}
                  >
                    {d}
                    {isToday && !isSelected && (
                      <span
                        className="absolute bottom-1 w-1 h-1 rounded-full"
                        style={{ background: 'var(--c-primary)' }}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Quick Footer */}
            <div
              className="pt-2.5 border-t flex items-center justify-between text-xs"
              style={{ borderColor: 'var(--c-hairline)' }}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onChange(todayStr);
                    setOpen(false);
                  }}
                  className="px-2 py-1 rounded-[6px] cursor-pointer transition-opacity hover:opacity-85"
                  style={{ background: 'var(--c-primary-soft)', color: 'var(--c-primary)' }}
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(monthStartStr);
                    setOpen(false);
                  }}
                  className="px-2 py-1 rounded-[6px] cursor-pointer transition-opacity hover:opacity-85"
                  style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                >
                  本月初
                </button>
              </div>
              <div className="flex items-center gap-2">
                {allowClear && value && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="cursor-pointer hover:underline"
                    style={{ color: 'var(--c-text-3)' }}
                  >
                    清除
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--c-text-3)' }}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
