import { AlertCircle, CheckCircle2, Ban, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl overflow-hidden">
      {/* Mobile card skeleton */}
      <div className="md:hidden divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
        {Array.from({ length: Math.min(rows, 4) }).map((_, r) => (
          <div key={r} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="h-4 bg-[#EAE7DF] dark:bg-[#232B3B] rounded w-40 animate-pulse" />
              <div className="h-3.5 bg-[#F2EFE8] dark:bg-[#1A212E] rounded w-16 animate-pulse" />
            </div>
            <div className="h-3.5 bg-[#F2EFE8] dark:bg-[#1A212E] rounded w-56 animate-pulse" />
          </div>
        ))}
      </div>

      {/* Desktop table skeleton */}
      <div className="hidden md:block">
        <div className="border-b border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#161D29] px-4 py-3 flex gap-4">
          {Array.from({ length: cols }).map((_, i) => (
            <div key={i} className="h-3.5 bg-[#EAE7DF] dark:bg-[#232B3B] rounded w-24 animate-pulse" />
          ))}
        </div>
        <div className="divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
          {Array.from({ length: rows }).map((_, r) => (
            <div key={r} className="px-4 py-3.5 flex items-center gap-4">
              {Array.from({ length: cols }).map((_, c) => (
                <div
                  key={c}
                  className="h-4 bg-[#F2EFE8] dark:bg-[#1A212E] rounded animate-pulse"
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
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50/90 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 rounded-xl px-4 py-3 text-sm text-red-900 dark:text-red-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="self-start sm:self-auto min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold text-red-800 dark:text-red-200 bg-red-100/80 dark:bg-red-900/40 hover:bg-red-200/80 dark:hover:bg-red-900/70 rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors"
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
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl px-5 sm:px-6 py-10 sm:py-12 text-center">
      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
        {title}
      </h3>
      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusIndicator({ active }: { active: boolean }) {
  if (active) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        Actif
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-800 dark:text-red-300 whitespace-nowrap">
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full sm:max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 animate-slide-up"
      >
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            aria-label="Fermer"
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{description}</p>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={`min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
              danger
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500'
            }`}
          >
            {isPending ? 'Traitement...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
