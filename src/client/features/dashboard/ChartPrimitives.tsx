import type { ReactNode } from 'react';
import { useTheme } from '../../context/ThemeContext.tsx';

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

export function getChartTheme(isDark: boolean, primaryHex = '#4F46E5') {
  return {
    grid: isDark ? '#1E293B' : '#E2E8F0',
    axis: isDark ? '#334155' : '#CBD5E1',
    tick: isDark ? '#94A3B8' : '#64748B',
    cursor: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.04)',
    track: isDark ? '#162033' : '#F1F5F9',
    cardBg: isDark ? '#0F172A' : '#FFFFFF',
    primary: primaryHex,
  };
}

export function ChartTooltipCard({
  title,
  subtitle,
  rows,
  footer,
}: ChartTooltipCardProps) {
  const { paletteOption, isDark } = useTheme();
  const accentColor = isDark ? paletteOption.darkSwatch : paletteOption.swatch;

  return (
    <div className="bg-[var(--ui-surface)]/95 backdrop-blur-sm border border-[var(--ui-border)] rounded-xl shadow-xl px-3.5 py-2.5 text-xs min-w-[190px] max-w-[265px]">
      <div className="pb-1.5 mb-1.5 border-b border-[var(--ui-border-subtle)]">
        <p className="font-display font-semibold text-[var(--ui-text)] truncate">{title}</p>
        {subtitle && (
          <p className="text-[11px] text-[var(--ui-text-secondary)] truncate mt-0.5">{subtitle}</p>
        )}
      </div>

      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[var(--ui-text-secondary)] min-w-0">
              {row.color && (
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: row.color }}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{row.label}</span>
            </span>
            <span className="font-mono font-semibold text-[var(--ui-text)] tabular-nums shrink-0">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {footer && (
        <div className="mt-2 pt-1.5 border-t border-[var(--ui-border-subtle)] flex items-center justify-between gap-3">
          <span className="text-[11px] text-[var(--ui-text-secondary)]">{footer.label}</span>
          <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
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
