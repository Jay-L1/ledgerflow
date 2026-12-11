import React, { useLayoutEffect, useRef, useState } from 'react';

export interface TabOption<T extends string = string> {
  key: T;
  label: string;
  count?: number;
  tone?: 'default' | 'neg';
}

interface SegmentedTabsProps<T extends string = string> {
  items: TabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

/**
 * Style 4A: Segmented Sliding Pill Tabs.
 * Preserves red tone for 'neg' tabs (e.g., 亏损项目).
 */
export function SegmentedTabs<T extends string = string>({
  items,
  value,
  onChange,
  className = '',
}: SegmentedTabsProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const activeItem = items.find((i) => i.key === value);

  const measure = () => {
    const btn = btnRefs.current[value];
    if (!btn) return;
    setThumb({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(() => measure());
    if (trackRef.current) ro.observe(trackRef.current);
    return () => ro.disconnect();
  }, [value, items.length]);

  return (
    <div ref={trackRef} className={`seg-track ${className}`} role="tablist">
      {thumb.ready && (
        <div
          className="seg-thumb"
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
            background: activeItem?.tone === 'neg' ? 'var(--c-neg-soft)' : 'var(--c-surface)',
            boxShadow:
              activeItem?.tone === 'neg'
                ? '0 0 0 1px var(--c-neg)'
                : '0 1px 3px rgba(0, 0, 0, 0.10)',
          }}
        />
      )}
      {items.map((item) => {
        const active = item.key === value;
        const isNeg = item.tone === 'neg';
        return (
          <button
            key={item.key}
            ref={(el) => {
              btnRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className="relative z-10 px-3.5 py-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
            style={{
              color: isNeg ? 'var(--c-neg)' : active ? 'var(--c-text)' : 'var(--c-text-2)',
            }}
          >
            {isNeg && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: 'var(--c-neg)' }}
              />
            )}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className="num text-[11px] px-1.5 py-0.2 rounded-[5px]"
                style={{
                  background: isNeg
                    ? 'var(--c-neg-soft)'
                    : active
                    ? 'var(--c-elevated)'
                    : 'var(--c-surface)',
                  color: isNeg ? 'var(--c-neg)' : active ? 'var(--c-text-2)' : 'var(--c-text-3)',
                }}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
