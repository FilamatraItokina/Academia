import { useQuery } from '@tanstack/react-query';
import { Eye, Search, X } from 'lucide-react';
import { useState } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { AuditLogItem, PaginatedResponse } from '../../types/api.ts';

const AUDIT_ACTIONS = [
  'BOOTSTRAP_ADMIN_ASSIGNED',
  'BOOTSTRAP_ROLE_ASSIGNED',
  'AUTH_LOGIN',
  'AUTH_LOGOUT',
  'PROFILE_UPDATED',
  'USER_CREATED',
  'USER_UPDATED',
  'USER_STATUS_CHANGED',
  'ROLE_PERMISSIONS_UPDATED',
  'SETTINGS_UPDATED',
];

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const params = new URLSearchParams({
    page: String(page),
    limit: '20',
  });
  if (search.trim()) params.set('search', search.trim());
  if (actionFilter) params.set('action', actionFilter);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', page, search, actionFilter],
    queryFn: () => apiFetch<PaginatedResponse<AuditLogItem>>(`/audit-logs?${params.toString()}`),
  });

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Journal d’audit & sécurité</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Traçabilité des connexions, modifications de rôles, statuts de comptes et paramètres critiques.
            </p>
          </div>
          {auditQuery.data && (
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {auditQuery.data.pagination.total} événement(s)
            </span>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrer par acteur, action ou entité..."
              className="w-full pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-slate-900"
            />
          </div>
          <select
            aria-label="Filtrer par type d’action"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 min-h-[42px] sm:min-h-0 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">Toutes les actions</option>
            {AUDIT_ACTIONS.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        {auditQuery.isLoading ? (
          <TableSkeleton rows={8} cols={5} />
        ) : auditQuery.isError ? (
          <ErrorBanner
            message={
              auditQuery.error instanceof ApiClientError
                ? auditQuery.error.message
                : 'Impossible de charger le journal d’audit.'
            }
            onRetry={() => auditQuery.refetch()}
          />
        ) : auditQuery.data && auditQuery.data.items.length === 0 ? (
          <EmptyState
            title="Aucun événement d’audit"
            description="Les actions administratives et connexions apparaîtront ici automatiquement."
          />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {auditQuery.data?.items.map((item) => (
                <div key={item.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                        {item.action}
                      </p>
                      <p className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(item.createdAt).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedLog(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/70 shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Inspecter
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono">
                    <span className="truncate">{item.actorEmail ?? 'Système'}</span>
                    <span className="shrink-0">
                      {item.entityType}
                      {item.entityId ? ` #${item.entityId}` : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Horodatage</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Acteur</th>
                    <th className="py-3 px-4">Cible</th>
                    <th className="py-3 px-4 text-right">Détails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {auditQuery.data?.items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono font-medium text-slate-900 dark:text-slate-100">
                        {item.action}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 font-mono">
                        {item.actorEmail ?? 'Système'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 font-mono">
                        {item.entityType}
                        {item.entityId ? ` #${item.entityId}` : ''}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspecter
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {auditQuery.data && auditQuery.data.pagination.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono tabular-nums">
                  Page {auditQuery.data.pagination.page} / {auditQuery.data.pagination.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="flex-1 sm:flex-none px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-50 cursor-pointer"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    disabled={page >= auditQuery.data.pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="flex-1 sm:flex-none px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-50 cursor-pointer"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl max-h-[90dvh] flex flex-col overflow-hidden animate-slide-up"
          >
            <div className="px-5 sm:px-6 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 shrink-0">
              <h3 className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 break-all pr-2">
                {selectedLog.action}
              </h3>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => setSelectedLog(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 sm:p-6 overflow-y-auto space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <p>
                  <span className="font-medium text-slate-900 dark:text-slate-100">Acteur :</span>{' '}
                  <span className="break-all">{selectedLog.actorEmail ?? 'Système'}</span>
                </p>
                <p>
                  <span className="font-medium text-slate-900 dark:text-slate-100">Adresse IP :</span>{' '}
                  <span className="font-mono">{selectedLog.ipAddress ?? 'Non renseignée'}</span>
                </p>
                <p>
                  <span className="font-medium text-slate-900 dark:text-slate-100">Horodatage :</span>{' '}
                  <span className="font-mono tabular-nums">
                    {new Date(selectedLog.createdAt).toISOString()}
                  </span>
                </p>
              </div>
              <pre className="p-3.5 bg-slate-950 border border-slate-800 text-slate-100 text-xs font-mono rounded-md overflow-x-auto whitespace-pre-wrap break-words">
                {JSON.stringify(selectedLog.details ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
