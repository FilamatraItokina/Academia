import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.ts';
import {
  processOutbox,
  removeOutboxItem,
  retryOutboxItem,
  subscribeSyncState,
  type SyncStateSnapshot,
} from '../../services/syncQueue.ts';

function formatRelativeTime(timestamp: number | null): string {
  if (!timestamp) return 'Jamais';
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'À l’instant';
  if (diffSec < 60) return `Il y a ${diffSec} s`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  return new Date(timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function SyncStatusControl() {
  const { school } = useAuth();
  const { isOnline } = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [syncState, setSyncState] = useState<SyncStateSnapshot>({
    items: [],
    pendingCount: 0,
    failedCount: 0,
    isSyncing: false,
    lastSyncedAt: null,
    lastSyncError: null,
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeSyncState(setSyncState), []);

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
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const totalQueued = syncState.pendingCount + syncState.failedCount;
  const hasError = syncState.failedCount > 0;

  const badgeTone = !isOnline
    ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70'
    : hasError
      ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70'
      : syncState.pendingCount > 0 || syncState.isSyncing
        ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/70'
        : 'text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#151B26] border-[#E5E2D9] dark:border-[#252E3F]';

  const label = !isOnline
    ? totalQueued > 0
      ? `Hors ligne (${totalQueued})`
      : 'Hors ligne'
    : hasError
      ? `${syncState.failedCount} conflit${syncState.failedCount > 1 ? 's' : ''}`
      : syncState.isSyncing
        ? 'Synchro...'
        : syncState.pendingCount > 0
          ? `${syncState.pendingCount} en attente`
          : 'Synchronisé';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="État de la synchronisation"
        className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${badgeTone}`}
      >
        {!isOnline ? (
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
        ) : hasError ? (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        ) : syncState.isSyncing ? (
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
        ) : syncState.pendingCount > 0 ? (
          <UploadCloud className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="hidden xl:inline">{label}</span>
        {totalQueued > 0 && <span className="xl:hidden font-mono tabular-nums">{totalQueued}</span>}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centre de synchronisation"
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl shadow-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[#EAE7DF] dark:border-[#1E2636] flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Synchronisation
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isOnline
                  ? `En ligne · Dernière synchro : ${formatRelativeTime(syncState.lastSyncedAt)}`
                  : 'Mode hors ligne actif (file persistante)'}
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline || syncState.isSyncing || syncState.pendingCount === 0}
              onClick={() => void processOutbox(school?.id ?? null)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 border border-indigo-200 dark:border-indigo-800/70 rounded-md cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
              Synchro
            </button>
          </div>

          {syncState.lastSyncError && (
            <div className="px-4 py-2 text-[11px] text-red-700 dark:text-red-300 bg-red-50/80 dark:bg-red-950/40 border-b border-red-200/70 dark:border-red-900/50">
              {syncState.lastSyncError}
            </div>
          )}

          <div className="max-h-64 overflow-y-auto divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
            {syncState.items.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Toutes les modifications sont synchronisées avec le serveur.
              </div>
            ) : (
              syncState.items.map((item) => (
                <div key={item.id} className="px-4 py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.label}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                        {item.method} {item.path}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                        item.status === 'failed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {item.status === 'failed' ? 'Conflit' : 'En attente'}
                    </span>
                  </div>
                  {item.lastError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400 leading-snug">
                      {item.lastError}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    {item.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => void retryOutboxItem(item.id)}
                        className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Réessayer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void removeOutboxItem(item.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Retirer
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
