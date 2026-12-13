import { AlertCircle, Ban, CheckCircle2, Inbox, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`bg-slate-200/75 dark:bg-slate-800/80 rounded-md animate-pulse ${className}`}
    />
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-xl overflow-hidden">
      {/* Mobile card skeleton */}
      <div className="md:hidden divide-y divide-[var(--ui-border-subtle)]">
        {Array.from({ length: Math.min(rows, 4) }).map((_, r) => (
          <div key={r} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-16" />
            </div>
            <Skeleton className="h-3.5 w-56" />
          </div>
        ))}
      </div>

      {/* Desktop table skeleton */}
      <div className="hidden md:block">
        <div className="border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/70 px-4 py-3 flex gap-4">
          {Array.from({ length: cols }).map((_, i) => (
            <Skeleton key={i} className="h-3.5 w-24" />
          ))}
        </div>
        <div className="divide-y divide-[var(--ui-border-subtle)]">
          {Array.from({ length: rows }).map((_, r) => (
            <div key={r} className="px-4 py-3.5 flex items-center gap-4">
              {Array.from({ length: cols }).map((_, c) => (
                <div
                  key={c}
                  className="h-4 bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse"
                  style={{ width: c === 0 ? '180px' : '110px' }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50/90 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 rounded-xl px-4 py-3 text-sm text-red-900 dark:text-red-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="self-start sm:self-auto min-h-[34px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold text-red-800 dark:text-red-200 bg-red-100/80 dark:bg-red-900/40 hover:bg-red-200/80 dark:hover:bg-red-900/70 rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          Réessayer
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-xl px-5 sm:px-6 py-12 text-center">
      <div className="mx-auto w-10 h-10 rounded-xl bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] flex items-center justify-center text-[var(--ui-text-secondary)] mb-3.5">
        {icon ?? <Inbox className="w-5 h-5" />}
      </div>
      <h3 className="font-display text-sm sm:text-base font-semibold text-[var(--ui-text)]">
        {title}
      </h3>
      <p className="mt-1 text-xs sm:text-sm text-[var(--ui-text-secondary)] max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusIndicator({ active }: { active: boolean }) {
  if (active) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        Actif
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
      <Ban className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
      Désactivé
    </span>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  isPending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  isPending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, isPending, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full sm:max-w-md bg-[var(--ui-surface)] border-t sm:border border-[var(--ui-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 animate-slide-up"
      >
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-display text-base font-semibold text-[var(--ui-text)]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="mt-2 text-sm text-[var(--ui-text-secondary)] leading-relaxed">{description}</p>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="min-h-[42px] sm:min-h-[36px] px-4 py-2 text-sm font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-lg hover:bg-[var(--ui-surface-subtle)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={`min-h-[42px] sm:min-h-[36px] px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {isPending ? 'Traitement...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
