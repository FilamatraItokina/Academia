import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Shield } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  TableSkeleton,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { PermissionItem, RoleWithPermissions } from '../../types/api.ts';

export function RolesPage() {
  const { hasPermission, refreshProfile } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canManage = hasPermission('roles:manage');

  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [draftPerms, setDraftPerms] = useState<string[]>([]);

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<{ items: RoleWithPermissions[] }>('/roles'),
  });

  const permissionsQuery = useQuery({
    queryKey: ['permissions'],
    queryFn: () => apiFetch<{ items: PermissionItem[] }>('/roles/permissions'),
  });

  const selectedRole = useMemo(() => {
    const list = rolesQuery.data?.items ?? [];
    if (list.length === 0) return null;
    return list.find((r) => r.id === selectedRoleId) ?? list[0];
  }, [rolesQuery.data, selectedRoleId]);

  useEffect(() => {
    if (selectedRole) {
      setDraftPerms(selectedRole.permissionCodes);
    }
  }, [selectedRole]);

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const perm of permissionsQuery.data?.items ?? []) {
      const list = groups.get(perm.module) ?? [];
      list.push(perm);
      groups.set(perm.module, list);
    }
    return Array.from(groups.entries());
  }, [permissionsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedRole) return;
      return apiFetch<{ roleId: number; permissionCodes: string[] }>(
        `/roles/${selectedRole.id}/permissions`,
        {
          method: 'PUT',
          body: JSON.stringify({ permissionCodes: draftPerms }),
        }
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      await refreshProfile();
      toast.success(`Les permissions du rôle ${selectedRole?.name} ont été enregistrées.`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de la sauvegarde.');
    },
  });

  const togglePerm = (code: string) => {
    if (!canManage) return;
    setDraftPerms((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code]
    );
  };

  const hasChanges =
    selectedRole != null &&
    (draftPerms.length !== selectedRole.permissionCodes.length ||
      draftPerms.some((p) => !selectedRole.permissionCodes.includes(p)));

  return (
    <AppLayout
      title="Rôles & Matrice des permissions"
      subtitle="Configurez précisément les autorisations des profils de l’établissement"
      actions={
        canManage && selectedRole ? (
          <Button
            variant="primary"
            size="sm"
            loading={saveMutation.isPending}
            disabled={!hasChanges}
            leftIcon={<Save className="w-3.5 h-3.5" />}
            onClick={() => saveMutation.mutate()}
          >
            Enregistrer la matrice
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {rolesQuery.isLoading || permissionsQuery.isLoading ? (
          <TableSkeleton rows={6} cols={3} />
        ) : rolesQuery.isError || permissionsQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger les rôles ou la matrice des permissions."
            onRetry={() => {
              rolesQuery.refetch();
              permissionsQuery.refetch();
            }}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Mobile horizontal scrollable role strip */}
            <div className="lg:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {rolesQuery.data?.items.map((role) => {
                const isSelected = selectedRole?.id === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-[var(--ui-surface)] border-[var(--ui-border)] text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
                    }`}
                  >
                    <span className="font-semibold">{role.name}</span>
                    <span
                      className={`font-mono tabular-nums text-[11px] ${
                        isSelected ? 'text-indigo-100' : 'text-[var(--ui-text-secondary)]'
                      }`}
                    >
                      ({role.userCount})
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Desktop sticky vertical role selector */}
            <Card className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 divide-y divide-[var(--ui-border-subtle)] overflow-hidden">
              {rolesQuery.data?.items.map((role) => {
                const isSelected = selectedRole?.id === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'bg-[var(--ui-surface)] text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{role.name}</span>
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isSelected ? 'text-indigo-100' : 'text-[var(--ui-text-secondary)]'
                        }`}
                      >
                        {role.userCount} util.
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-xs line-clamp-2 ${
                        isSelected ? 'text-indigo-100' : 'text-[var(--ui-text-secondary)]'
                      }`}
                    >
                      {role.description}
                    </p>
                  </button>
                );
              })}
            </Card>

            <Card className="lg:col-span-8 p-5 sm:p-6">
              {selectedRole && (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[var(--ui-border-subtle)]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <h2 className="font-display text-base font-semibold text-[var(--ui-text)]">
                          {selectedRole.name}
                        </h2>
                        <Badge variant="neutral" className="font-mono">
                          {selectedRole.code}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                        {selectedRole.description}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums shrink-0">
                      {draftPerms.length} permission(s)
                    </span>
                  </div>

                  <div className="mt-5 space-y-6">
                    {groupedPermissions.map(([moduleName, perms]) => (
                      <div key={moduleName}>
                        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--ui-text-secondary)] pb-2 border-b border-[var(--ui-border-subtle)]">
                          {moduleName}
                        </h3>
                        <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {perms.map((perm) => {
                            const checked = draftPerms.includes(perm.code);
                            const isLockedAdminPerm =
                              selectedRole.code === 'ADMIN' && perm.code === 'roles:manage';

                            return (
                              <label
                                key={perm.code}
                                className={`flex items-start gap-2.5 p-3 min-h-[44px] border rounded-xl text-xs transition-colors ${
                                  canManage && !isLockedAdminPerm
                                    ? 'cursor-pointer hover:bg-[var(--ui-surface-subtle)]'
                                    : 'opacity-80 cursor-default'
                                } ${
                                  checked
                                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/35'
                                    : 'border-[var(--ui-border)] bg-[var(--ui-surface)]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canManage || isLockedAdminPerm}
                                  onChange={() => togglePerm(perm.code)}
                                  className="mt-0.5 w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-mono font-medium text-[var(--ui-text)]">
                                    {perm.code}
                                  </div>
                                  <div className="mt-0.5 text-[var(--ui-text-secondary)] leading-snug">
                                    {perm.description}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Card>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
