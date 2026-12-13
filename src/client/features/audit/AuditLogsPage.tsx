import { useQuery } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  Input,
  Modal,
  Select,
  type DataTableColumn,
} from '../../components/ui/index.ts';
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

  const columns = useMemo<DataTableColumn<AuditLogItem>[]>(
    () => [
      {
        key: 'createdAt',
        header: 'Horodatage',
        sortValue: (row) => row.createdAt,
        render: (row) => (
          <span className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums whitespace-nowrap">
            {new Date(row.createdAt).toLocaleString('fr-FR', {
              dateStyle: 'short',
              timeStyle: 'medium',
            })}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        sortValue: (row) => row.action,
        render: (row) => (
          <Badge variant="neutral" className="font-mono">
            {row.action}
          </Badge>
        ),
      },
      {
        key: 'actorEmail',
        header: 'Acteur',
        sortValue: (row) => row.actorEmail ?? 'Système',
        render: (row) => (
          <span className="text-xs font-mono text-[var(--ui-text)]">
            {row.actorEmail ?? 'Système'}
          </span>
        ),
      },
      {
        key: 'target',
        header: 'Cible',
        sortValue: (row) => `${row.entityType} ${row.entityId ?? ''}`,
        render: (row) => (
          <span className="text-xs font-mono text-[var(--ui-text-secondary)]">
            {row.entityType}
            {row.entityId ? ` #${row.entityId}` : ''}
          </span>
        ),
      },
      {
        key: 'details',
        header: 'Détails',
        align: 'right',
        render: (row) => (
          <Button
            variant="secondary"
            size="xs"
            leftIcon={<Eye className="w-3.5 h-3.5" />}
            onClick={() => setSelectedLog(row)}
          >
            Inspecter
          </Button>
        ),
      },
    ],
    []
  );

  return (
    <AppLayout
      title="Journal d’audit & sécurité"
      subtitle="Traçabilité des connexions, modifications de rôles, statuts de comptes et paramètres critiques"
      actions={
        auditQuery.data ? (
          <Badge variant="neutral" className="font-mono tabular-nums">
            {auditQuery.data.pagination.total} événement(s)
          </Badge>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <Card className="p-3.5 sm:p-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                leftIcon={<Search className="w-4 h-4" />}
                placeholder="Filtrer par acteur, action ou entité..."
              />
            </div>
            <Select
              aria-label="Filtrer par type d’action"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="sm:w-64"
            >
              <option value="">Toutes les actions</option>
              {AUDIT_ACTIONS.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </Select>
          </div>
        </Card>

        {auditQuery.isError ? (
          <ErrorBanner
            message={
              auditQuery.error instanceof ApiClientError
                ? auditQuery.error.message
                : 'Impossible de charger le journal d’audit.'
            }
            onRetry={() => auditQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={auditQuery.data?.items ?? []}
            columns={columns}
            getRowKey={(row) => row.id}
            isLoading={auditQuery.isLoading}
            skeletonRows={8}
            emptyTitle="Aucun événement d’audit"
            emptyDescription="Les actions administratives et connexions apparaîtront ici automatiquement."
            pagination={
              auditQuery.data
                ? {
                    page: auditQuery.data.pagination.page,
                    totalPages: auditQuery.data.pagination.totalPages,
                    total: auditQuery.data.pagination.total,
                    limit: auditQuery.data.pagination.limit,
                    itemLabel: 'événement(s)',
                    onPageChange: setPage,
                  }
                : undefined
            }
            renderMobileCard={(item) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <Badge variant="neutral" className="font-mono break-all">
                      {item.action}
                    </Badge>
                    <p className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums">
                      {new Date(item.createdAt).toLocaleString('fr-FR', {
                        dateStyle: 'short',
                        timeStyle: 'medium',
                      })}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                    onClick={() => setSelectedLog(item)}
                  >
                    Inspecter
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ui-text-secondary)] font-mono">
                  <span className="truncate">{item.actorEmail ?? 'Système'}</span>
                  <span className="shrink-0">
                    {item.entityType}
                    {item.entityId ? ` #${item.entityId}` : ''}
                  </span>
                </div>
              </div>
            )}
          />
        )}
      </div>

      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        size="md"
        title={selectedLog?.action ?? 'Détail de l’événement'}
        subtitle={
          selectedLog
            ? `${selectedLog.entityType}${selectedLog.entityId ? ` #${selectedLog.entityId}` : ''}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setSelectedLog(null)}>
            Fermer
          </Button>
        }
      >
        {selectedLog && (
          <div className="space-y-4">
            <div className="space-y-2 text-xs text-[var(--ui-text-secondary)]">
              <p>
                <span className="font-semibold text-[var(--ui-text)]">Acteur :</span>{' '}
                <span className="font-mono break-all">{selectedLog.actorEmail ?? 'Système'}</span>
              </p>
              <p>
                <span className="font-semibold text-[var(--ui-text)]">Adresse IP :</span>{' '}
                <span className="font-mono">{selectedLog.ipAddress ?? 'Non renseignée'}</span>
              </p>
              <p>
                <span className="font-semibold text-[var(--ui-text)]">Horodatage :</span>{' '}
                <span className="font-mono tabular-nums">
                  {new Date(selectedLog.createdAt).toISOString()}
                </span>
              </p>
            </div>
            <pre className="p-3.5 bg-slate-950 border border-slate-800 text-slate-100 text-xs font-mono rounded-xl overflow-x-auto whitespace-pre-wrap break-words">
              {JSON.stringify(selectedLog.details ?? {}, null, 2)}
            </pre>
          </div>
        )}
      </Modal>
    </AppLayout>
  );
}
