import type { ReactNode } from 'react';

export interface ChartTooltipRow {
  label: string;
  value: string;
  color?: string;
}

interface ChartTooltipCardProps {
  title: string;
  subtitle?: string;
  rows: ChartTooltipRow[];
  footer?: { label: string; value: string };
}

export function getChartTheme(isDark: boolean) {
  return {
    grid: isDark ? '#1F2634' : '#EAE7DF',
    axis: isDark ? '#2B3548' : '#D6D2C6',
    tick: isDark ? '#94A3B8' : '#64748B',
    cursor: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(20, 24, 31, 0.04)',
    track: isDark ? '#1A212E' : '#F2EFE8',
    cardBg: isDark ? '#121721' : '#FFFFFF',
  };
}

export function ChartTooltipCard({
  title,
  subtitle,
  rows,
  footer,
}: ChartTooltipCardProps) {
  return (
    <div className="bg-white/95 dark:bg-[#0D1118]/95 backdrop-blur-sm border border-[#E5E2D9] dark:border-[#252E3F] rounded-xl shadow-xl px-3.5 py-2.5 text-xs min-w-[190px] max-w-[265px]">
      <div className="pb-1.5 mb-1.5 border-b border-[#EFECE4] dark:border-[#1E2635]">
        <p className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
          {title}
        </p>
        {subtitle && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {subtitle}
          </p>
        )}
      </div>

      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 min-w-0">
              {row.color && (
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: row.color }}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{row.label}</span>
            </span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {footer && (
        <div className="mt-2 pt-1.5 border-t border-[#EFECE4] dark:border-[#1E2635] flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{footer.label}</span>
          <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {footer.value}
          </span>
        </div>
      )}
    </div>
  );
}

interface ChartScrollContainerProps {
  itemCount: number;
  minWidthPerItem?: number;
  heightClassName?: string;
  children: ReactNode;
}

export function ChartScrollContainer({
  itemCount,
  minWidthPerItem = 52,
  heightClassName = 'h-64',
  children,
}: ChartScrollContainerProps) {
  const needsScroll = itemCount > 6;
  const minWidthPx = needsScroll ? Math.max(420, itemCount * minWidthPerItem) : undefined;

  return (
    <div className="w-full overflow-x-auto no-scrollbar">
      <div
        className={`${heightClassName} w-full`}
        style={minWidthPx ? { minWidth: `${minWidthPx}px` } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
