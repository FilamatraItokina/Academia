import { useEffect, useId, useState } from 'react';

interface AcademiaLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  subtitle?: string;
  tone?: 'dark-surface' | 'light-surface' | 'auto';
  appName?: string | null;
  appIconUrl?: string | null;
}

export function AcademiaLogo({
  size = 'md',
  showWordmark = true,
  subtitle,
  tone = 'auto',
  appName,
  appIconUrl,
}: AcademiaLogoProps) {
  const gradId = useId();
  const [iconError, setIconError] = useState(false);

  useEffect(() => {
    setIconError(false);
  }, [appIconUrl]);

  const dimensions =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';

  const wordmarkColor =
    tone === 'dark-surface'
      ? 'text-white'
      : tone === 'light-surface'
        ? 'text-slate-900'
        : 'text-slate-900 dark:text-white';

  const subtitleColor =
    tone === 'dark-surface'
      ? 'text-slate-400'
      : tone === 'light-surface'
        ? 'text-slate-500'
        : 'text-slate-500 dark:text-slate-400';

  const displayName = appName?.trim() || 'Académia';
  const cleanIcon = appIconUrl?.trim() || '';
  const showCustomIcon =
    !iconError &&
    Boolean(cleanIcon) &&
    (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(cleanIcon) ||
      cleanIcon.startsWith('https://'));

  return (
    <span className="inline-flex items-center gap-2.5 select-none min-w-0">
      {showCustomIcon ? (
        <img
          src={cleanIcon}
          alt={displayName}
          referrerPolicy="no-referrer"
          onError={() => setIconError(true)}
          className={`${dimensions} shrink-0 rounded-[10px] object-cover ring-1 ring-black/10 dark:ring-white/15 bg-white`}
        />
      ) : (
        <svg
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${dimensions} shrink-0`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#17389A" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="36" height="36" rx="10" fill={`url(#${gradId})`} />
          <rect
            x="2.5"
            y="2.5"
            width="35"
            height="35"
            rx="9.5"
            stroke="rgba(255,255,255,0.18)"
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
      )}

      {showWordmark && (
        <span className="flex flex-col leading-none min-w-0">
          <span
            className={`font-display font-bold tracking-tight truncate ${
              size === 'lg' ? 'text-xl' : 'text-[17px]'
            } ${wordmarkColor}`}
          >
            {displayName}
          </span>
          {subtitle && (
            <span
              className={`mt-0.5 text-[10px] font-mono uppercase tracking-[0.14em] truncate ${subtitleColor}`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
