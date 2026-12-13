import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, KeyRound, Plus, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmModal,
  DataTable,
  ErrorBanner,
  FormField,
  FormSection,
  Input,
  Modal,
  Select,
  StatusIndicator,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  PaginatedResponse,
  RoleWithPermissions,
  UserProfile,
} from '../../types/api.ts';

const userFormSchema = z.object({
  email: z.string().trim().email('Adresse e-mail valide requise.'),
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  phone: z.string().trim().max(30).optional(),
  isActive: z.boolean(),
  roleCodes: z.array(z.string()).min(1, 'Sélectionnez au moins un rôle.'),
  localPassword: z
    .string()
    .trim()
    .refine((v) => v === '' || v.length >= 8, {
      message: 'Minimum 8 caractères si renseigné.',
    })
    .optional(),
});

type UserFormValues = z.infer<typeof userFormSchema>;

export function UsersPage() {
  const { profile: currentUser, hasPermission, authMode } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canWrite = hasPermission('users:write');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [toggleTarget, setToggleTarget] = useState<UserProfile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<UserProfile | null>(null);
  const [nextLocalPassword, setNextLocalPassword] = useState('');

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: '15',
  });
  if (search.trim()) queryParams.set('search', search.trim());
  if (roleFilter) queryParams.set('roleCode', roleFilter);
  if (statusFilter !== 'all') queryParams.set('isActive', statusFilter);

  const usersQuery = useQuery({
    queryKey: ['users', page, search, roleFilter, statusFilter],
    queryFn: () => apiFetch<PaginatedResponse<UserProfile>>(`/users?${queryParams.toString()}`),
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<{ items: RoleWithPermissions[] }>('/roles'),
  });

  const form = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      email: '',
      firstName: '',
      lastName: '',
      phone: '',
      isActive: true,
      roleCodes: ['TEACHER'],
      localPassword: '',
    },
  });

  const openCreateModal = () => {
    setEditingUser(null);
    form.reset({
      email: '',
      firstName: '',
      lastName: '',
      phone: '',
      isActive: true,
      roleCodes: ['TEACHER'],
      localPassword: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (user: UserProfile) => {
    setEditingUser(user);
    form.reset({
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone ?? '',
      isActive: user.isActive,
      roleCodes: user.roles.map((r) => r.code),
      localPassword: '',
    });
    setModalOpen(true);
  };

  const saveUserMutation = useMutation({
    mutationFn: async (values: UserFormValues) => {
      if (editingUser) {
        return apiFetch<UserProfile>(`/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: values.firstName,
            lastName: values.lastName,
            phone: values.phone || null,
            isActive: values.isActive,
            roleCodes: values.roleCodes,
          }),
        });
      }
      return apiFetch<UserProfile>('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: values.email,
          firstName: values.firstName,
          lastName: values.lastName,
          phone: values.phone || null,
          isActive: values.isActive,
          roleCodes: values.roleCodes,
          ...(authMode.localSinglePcMode && values.localPassword?.trim()
            ? { localPassword: values.localPassword.trim() }
            : {}),
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-users-count'] });
      setModalOpen(false);
      toast.success(
        editingUser
          ? 'Le compte utilisateur a été mis à jour.'
          : 'Le compte utilisateur a été créé.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (user: UserProfile) =>
      apiFetch<UserProfile>(`/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setToggleTarget(null);
      toast.success(
        updated.isActive
          ? `Le compte de ${updated.firstName} ${updated.lastName} est activé.`
          : `Le compte de ${updated.firstName} ${updated.lastName} est désactivé.`
      );
    },
    onError: (err) => {
      setToggleTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (user: UserProfile) =>
      apiFetch<void>(`/users/${user.id}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, user) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-users-count'] });
      setDeleteTarget(null);
      toast.success(`Le compte de ${user.firstName} ${user.lastName} a été supprimé.`);
    },
    onError: (err) => {
      setDeleteTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const setLocalPasswordMutation = useMutation({
    mutationFn: async ({ userId, password }: { userId: number; password: string }) =>
      apiFetch<void>(`/users/${userId}/local-password`, {
        method: 'PUT',
        body: JSON.stringify({ password }),
      }),
    onSuccess: () => {
      const target = passwordTarget;
      setPasswordTarget(null);
      setNextLocalPassword('');
      toast.success(
        target
          ? `Mot de passe local défini pour ${target.firstName} ${target.lastName}.`
          : 'Mot de passe local enregistré.'
      );
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Impossible de définir le mot de passe.'
      );
    },
  });

  const watchedRoles = form.watch('roleCodes');

  const toggleRoleInForm = (code: string) => {
    const current = form.getValues('roleCodes');
    if (current.includes(code)) {
      form.setValue(
        'roleCodes',
        current.filter((c) => c !== code),
        { shouldValidate: true }
      );
    } else {
      form.setValue('roleCodes', [...current, code], { shouldValidate: true });
    }
  };

  const columns: DataTableColumn<UserProfile>[] = [
    {
      key: 'user',
      header: 'Utilisateur',
      sortValue: (u) => `${u.lastName} ${u.firstName}`,
      render: (user) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            src={user.avatarUrl}
            firstName={user.firstName}
            lastName={user.lastName}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--ui-text)] truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-xs text-[var(--ui-text-secondary)] font-mono truncate">
              {user.email}
              {user.phone ? ` · ${user.phone}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Rôles attribués',
      render: (user) =>
        user.roles.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {user.roles.map((r) => (
              <Badge key={r.code} variant="primary">
                {r.name}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-[var(--ui-text-secondary)]">Aucun rôle attribué</span>
        ),
    },
    {
      key: 'status',
      header: 'Statut',
      sortValue: (u) => (u.isActive ? 1 : 0),
      render: (user) => <StatusIndicator active={user.isActive} />,
    },
    {
      key: 'lastLoginAt',
      header: 'Dernière connexion',
      sortValue: (u) => u.lastLoginAt ?? '',
      render: (user) => (
        <span className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums whitespace-nowrap">
          {user.lastLoginAt
            ? new Date(user.lastLoginAt).toLocaleString('fr-FR', {
                dateStyle: 'short',
                timeStyle: 'short',
              })
            : 'Jamais connecté'}
        </span>
      ),
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (user: UserProfile) => (
              <div className="inline-flex items-center gap-1.5 justify-end">
                <Button
                  size="xs"
                  variant="secondary"
                  leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                  onClick={() => openEditModal(user)}
                >
                  Modifier
                </Button>
                {authMode.localSinglePcMode && (
                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setPasswordTarget(user);
                      setNextLocalPassword('');
                    }}
                    title="Définir le mot de passe local"
                  >
                    Mot de passe
                  </Button>
                )}
                {currentUser?.id !== user.id && (
                  <>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setToggleTarget(user)}
                      leftIcon={
                        user.isActive ? (
                          <UserX className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        )
                      }
                    >
                      {user.isActive ? 'Désactiver' : 'Activer'}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={`Supprimer ${user.firstName} ${user.lastName}`}
                      title="Supprimer le compte"
                      onClick={() => setDeleteTarget(user)}
                      className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <AppLayout
      title="Annuaire & Comptes utilisateurs"
      subtitle="Gérez les accès par rôle, pré-enregistrez le personnel et contrôlez l’activation des comptes."
      actions={
        <div className="flex items-center gap-3">
          {usersQuery.data && (
            <Badge variant="neutral" className="font-mono tabular-nums">
              {usersQuery.data.pagination.total} compte(s)
            </Badge>
          )}
          {canWrite && (
            <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateModal}>
              Nouvel utilisateur
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-3.5 sm:p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="flex-1 min-w-0">
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                leftIcon={<Search className="w-4 h-4" />}
                placeholder="Rechercher par nom, prénom ou adresse e-mail..."
              />
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <Select
                aria-label="Filtrer par rôle"
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setPage(1);
                }}
                className="sm:w-48"
              >
                <option value="">Tous les rôles</option>
                {rolesQuery.data?.items.map((role) => (
                  <option key={role.code} value={role.code}>
                    {role.name}
                  </option>
                ))}
              </Select>

              <div className="flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'Tous' },
                    { id: 'true', label: 'Actifs' },
                    { id: 'false', label: 'Désactivés' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setPage(1);
                    }}
                    className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                        : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {usersQuery.isError ? (
          <ErrorBanner
            message={
              usersQuery.error instanceof ApiClientError
                ? usersQuery.error.message
                : 'Impossible de charger la liste des utilisateurs.'
            }
            onRetry={() => usersQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={usersQuery.data?.items ?? []}
            columns={columns}
            getRowKey={(u) => u.id}
            isLoading={usersQuery.isLoading}
            skeletonRows={6}
            emptyTitle="Aucun utilisateur trouvé"
            emptyDescription="Modifiez vos filtres ou créez un nouveau compte utilisateur."
            emptyAction={
              canWrite ? (
                <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateModal}>
                  Créer un utilisateur
                </Button>
              ) : undefined
            }
            pagination={
              usersQuery.data
                ? {
                    page: usersQuery.data.pagination.page,
                    totalPages: usersQuery.data.pagination.totalPages,
                    total: usersQuery.data.pagination.total,
                    limit: 15,
                    itemLabel: 'compte(s)',
                    onPageChange: setPage,
                  }
                : undefined
            }
            renderMobileCard={(user) => (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={user.avatarUrl}
                      firstName={user.firstName}
                      lastName={user.lastName}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--ui-text)] truncate">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-xs text-[var(--ui-text-secondary)] font-mono break-all">
                        {user.email}
                        {user.phone ? ` · ${user.phone}` : ''}
                      </p>
                    </div>
                  </div>
                  <StatusIndicator active={user.isActive} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {user.roles.length > 0 ? (
                      user.roles.map((r) => (
                        <Badge key={r.code} variant="primary">
                          {r.name}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-[var(--ui-text-secondary)]">Aucun rôle attribué</span>
                    )}
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--ui-text-secondary)]">
                    {user.lastLoginAt
                      ? new Date(user.lastLoginAt).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : 'Jamais connecté'}
                  </span>
                </div>

                {canWrite && (
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                      onClick={() => openEditModal(user)}
                    >
                      Modifier
                    </Button>
                    {authMode.localSinglePcMode && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setPasswordTarget(user);
                          setNextLocalPassword('');
                        }}
                      >
                        Mot de passe
                      </Button>
                    )}
                    {currentUser?.id !== user.id && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => setToggleTarget(user)}
                          leftIcon={
                            user.isActive ? (
                              <UserX className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            )
                          }
                        >
                          {user.isActive ? 'Désactiver' : 'Activer'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Supprimer ${user.firstName} ${user.lastName}`}
                          onClick={() => setDeleteTarget(user)}
                          className="text-red-600 dark:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          />
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? 'Modifier le compte utilisateur' : 'Créer un compte utilisateur'}
        subtitle="Renseignez l’identité, les rôles RBAC et l’état d’activation du compte."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button
              type="submit"
              form="user-account-form"
              loading={saveUserMutation.isPending}
            >
              {editingUser ? 'Enregistrer' : 'Créer le compte'}
            </Button>
          </>
        }
      >
        <form
          id="user-account-form"
          onSubmit={form.handleSubmit((vals) => saveUserMutation.mutate(vals))}
          className="space-y-5"
        >
          <FormSection title="Identité & Coordonnées">
            <FormField
              label="Adresse e-mail professionnelle ou scolaire"
              required
              error={form.formState.errors.email?.message}
            >
              <Input
                type="email"
                disabled={Boolean(editingUser)}
                hasError={Boolean(form.formState.errors.email)}
                {...form.register('email')}
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Prénom"
                required
                error={form.formState.errors.firstName?.message}
              >
                <Input
                  type="text"
                  hasError={Boolean(form.formState.errors.firstName)}
                  {...form.register('firstName')}
                />
              </FormField>
              <FormField
                label="Nom"
                required
                error={form.formState.errors.lastName?.message}
              >
                <Input
                  type="text"
                  hasError={Boolean(form.formState.errors.lastName)}
                  {...form.register('lastName')}
                />
              </FormField>
            </div>

            <FormField label="Téléphone (optionnel)">
              <Input
                type="text"
                placeholder="+33 6 00 00 00 00"
                {...form.register('phone')}
              />
            </FormField>
          </FormSection>

          <FormSection title="Rôles & Sécurité">
            <FormField
              label="Rôles attribués"
              required
              error={form.formState.errors.roleCodes?.message}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {rolesQuery.data?.items.map((role) => {
                  const checked = watchedRoles.includes(role.code);
                  return (
                    <label
                      key={role.code}
                      className={`flex items-center gap-2.5 px-3 py-2 min-h-[40px] border rounded-lg text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 text-[var(--ui-text)] font-medium'
                          : 'border-[var(--ui-border)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRoleInForm(role.code)}
                        className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 shrink-0"
                      />
                      <span className="truncate">{role.name}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>

            {!editingUser && authMode.localSinglePcMode && (
              <FormField
                label="Mot de passe local initial (optionnel)"
                hint="8 caractères minimum pour permettre la connexion directe sur ce poste."
                error={form.formState.errors.localPassword?.message}
              >
                <Input
                  type="password"
                  hasError={Boolean(form.formState.errors.localPassword)}
                  placeholder="Permet la connexion directe sur ce poste"
                  {...form.register('localPassword')}
                />
              </FormField>
            )}

            <label className="flex items-center gap-2.5 pt-1 text-sm text-[var(--ui-text)] cursor-pointer">
              <input
                type="checkbox"
                {...form.register('isActive')}
                className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 shrink-0"
              />
              <span>Compte actif (autorisé à se connecter)</span>
            </label>
          </FormSection>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.isActive
            ? 'Désactiver le compte utilisateur ?'
            : 'Réactiver le compte utilisateur ?'
        }
        description={
          toggleTarget?.isActive
            ? `${toggleTarget.firstName} ${toggleTarget.lastName} (${toggleTarget.email}) ne pourra plus accéder à la plateforme tant que le compte restera désactivé.`
            : `${toggleTarget?.firstName} ${toggleTarget?.lastName} retrouvera l’accès à ses espaces selon ses rôles attribués.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Désactiver le compte' : 'Activer le compte'}
        danger={Boolean(toggleTarget?.isActive)}
        isPending={toggleStatusMutation.isPending}
        onConfirm={() => toggleTarget && toggleStatusMutation.mutate(toggleTarget)}
        onCancel={() => setToggleTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Supprimer définitivement le compte de ${deleteTarget.firstName} ${deleteTarget.lastName} ?`
            : 'Supprimer le compte utilisateur ?'
        }
        description={
          deleteTarget
            ? `Le compte (${deleteTarget.email}) et ses rôles attribués seront supprimés définitivement. L’historique des actions passées reste conservé dans le journal d’audit.`
            : ''
        }
        confirmLabel="Supprimer définitivement"
        danger
        isPending={deleteUserMutation.isPending}
        onConfirm={() => deleteTarget && deleteUserMutation.mutate(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={Boolean(passwordTarget)}
        onClose={() => setPasswordTarget(null)}
        title="Mot de passe local"
        subtitle={
          passwordTarget
            ? `${passwordTarget.firstName} ${passwordTarget.lastName} (${passwordTarget.email})`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPasswordTarget(null)}>
              Annuler
            </Button>
            <Button
              disabled={nextLocalPassword.length < 8}
              loading={setLocalPasswordMutation.isPending}
              onClick={() =>
                passwordTarget &&
                setLocalPasswordMutation.mutate({
                  userId: passwordTarget.id,
                  password: nextLocalPassword,
                })
              }
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <FormField
          label="Nouveau mot de passe"
          required
          hint="8 caractères minimum requis pour la sécurité locale."
        >
          <Input
            type="password"
            minLength={8}
            value={nextLocalPassword}
            onChange={(e) => setNextLocalPassword(e.target.value)}
            placeholder="Minimum 8 caractères"
          />
        </FormField>
      </Modal>
    </AppLayout>
  );
}
