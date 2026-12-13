import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sanitizeImageSrc } from '../../utils/safeUrl.ts';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'lg',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const sizeClass =
    size === 'sm'
      ? 'sm:max-w-sm'
      : size === 'md'
        ? 'sm:max-w-md'
        : size === 'lg'
          ? 'sm:max-w-lg'
          : size === 'xl'
            ? 'sm:max-w-2xl'
            : 'sm:max-w-4xl';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${sizeClass} max-h-[92dvh] flex flex-col bg-[var(--ui-surface)] border-t sm:border border-[var(--ui-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden animate-slide-up`}
      >
        <div className="px-5 py-4 border-b border-[var(--ui-border)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[var(--ui-text)] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 overscroll-contain">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3.5 border-t border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/50 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Dropdown({
  trigger,
  align = 'right',
  widthClass = 'w-56',
  children,
}: {
  trigger: (args: { open: boolean; toggle: () => void }) => ReactNode;
  align?: 'left' | 'right';
  widthClass?: string;
  children: (args: { close: () => void }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((prev) => !prev) })}
      {open && (
        <div
          role="menu"
          className={`absolute z-40 mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} ${widthClass} bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-xl shadow-xl py-1.5 animate-fade-in`}
        >
          {children({ close: () => setOpen(false) })}
        </div>
      )}
    </div>
  );
}

export function DropdownItem({
  icon,
  danger = false,
  onClick,
  children,
}: {
  icon?: ReactNode;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
        danger
          ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
          : 'text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
      }`}
    >
      {icon}
      <span className="truncate">{children}</span>
    </button>
  );
}

export function Tooltip({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <span className="relative group inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 text-[11px] font-medium text-white bg-slate-900 dark:bg-slate-800 rounded-md whitespace-nowrap shadow-md z-50"
      >
        {label}
      </span>
    </span>
  );
}

export function Avatar({
  src,
  firstName,
  lastName,
  name,
  size = 'md',
  className = '',
}: {
  src?: string | null;
  firstName?: string;
  lastName?: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const safeSrc = sanitizeImageSrc(src);
  const nameParts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const resolvedFirst = firstName ?? nameParts[0] ?? '';
  const resolvedLast = lastName ?? (nameParts.length > 1 ? nameParts[nameParts.length - 1] : '');
  const initials = `${resolvedFirst[0] ?? ''}${resolvedLast[0] ?? ''}`.toUpperCase() || 'AC';
  const altLabel = `${resolvedFirst} ${resolvedLast}`.trim() || name || 'Avatar';

  const sizeClass =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
        ? 'w-8 h-8 text-xs'
        : size === 'md'
          ? 'w-9 h-9 text-xs'
          : size === 'lg'
            ? 'w-12 h-12 text-sm'
            : 'w-16 h-16 text-lg';

  if (safeSrc) {
    return (
      <img
        src={safeSrc}
        alt={altLabel}
        referrerPolicy="no-referrer"
        className={`${sizeClass} rounded-lg object-cover border border-[var(--ui-border)] shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 font-mono font-semibold flex items-center justify-center shrink-0 ${className}`}
    >
      {initials}
    </div>
  );
}
