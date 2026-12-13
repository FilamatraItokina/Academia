import { useId } from 'react';
import { useTheme } from '../../context/ThemeContext.tsx';

interface AcademiaLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  title?: string;
  subtitle?: string;
  tone?: 'dark-surface' | 'light-surface' | 'auto';
}

export function AcademiaLogo({
  size = 'md',
  showWordmark = true,
  title = 'Académia',
  subtitle,
  tone = 'auto',
}: AcademiaLogoProps) {
  const gradId = useId();
  const { paletteOption } = useTheme();
  const dimensions =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';

  const wordmarkColor =
    tone === 'dark-surface'
      ? 'text-white'
      : tone === 'light-surface'
        ? 'text-slate-900'
        : 'text-[var(--ui-text)]';

  const subtitleColor =
    tone === 'dark-surface'
      ? 'text-slate-400'
      : tone === 'light-surface'
        ? 'text-slate-500'
        : 'text-[var(--ui-text-secondary)]';

  return (
    <span className="inline-flex items-center gap-2.5 select-none min-w-0">
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${dimensions} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={paletteOption.primaryHex} />
            <stop offset="100%" stopColor="#1E1B4B" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="10" fill={`url(#${gradId})`} />
        <rect
          x="2.5"
          y="2.5"
          width="35"
          height="35"
          rx="9.5"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="1"
        />
        <path
          d="M20 9.5L11.2 29.5H15.1L20 17.6L24.9 29.5H28.8L20 9.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M15.4 24.4H24.6"
          stroke="#F59E0B"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="20" cy="8.2" r="1.4" fill="#FBBF24" />
      </svg>

      {showWordmark && (
        <span className="flex flex-col leading-none min-w-0">
          <span
            className={`font-display font-bold tracking-tight truncate ${
              size === 'lg' ? 'text-xl' : 'text-[16px]'
            } ${wordmarkColor}`}
          >
            {title}
          </span>
          {subtitle && (
            <span
              className={`mt-1 text-[11px] font-medium truncate ${subtitleColor}`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
