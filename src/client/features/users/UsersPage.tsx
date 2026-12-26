import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Eye, EyeOff, ImagePlus, KeyRound, Plus, Search, ShieldCheck, Trash2, UserCheck, UserX, X } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  StatusIndicator,
  TableSkeleton,
} from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  PaginatedResponse,
  RoleWithPermissions,
  UserProfile,
} from '../../types/api.ts';
import { fileToResizedIconDataUrl } from '../../utils/imageUpload.ts';
import { UserScopesModal } from './UserScopesModal.tsx';

const userFormSchema = z
  .object({
    isEditing: z.boolean(),
    email: z.string().trim().email('Adresse e-mail valide requise.'),
    firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
    lastName: z.string().trim().min(1, 'Nom requis.').max(80),
    phone: z.string().trim().max(30).optional(),
    isActive: z.boolean(),
    roleCodes: z.array(z.string()).min(1, 'Sélectionnez au moins un rôle.'),
    localPassword: z.string().max(128, '128 caractères maximum.').optional(),
    confirmLocalPassword: z.string().max(128).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.isEditing) return;
    if (!d.localPassword || d.localPassword.length < 10) {
      ctx.addIssue({
        code: 'custom',
        path: ['localPassword'],
        message: 'Minimum 10 caractères (lettre et chiffre requis).',
      });
    }
    if (!d.confirmLocalPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmLocalPassword'],
        message: 'La confirmation du mot de passe est requise.',
      });
    } else if (d.confirmLocalPassword !== d.localPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmLocalPassword'],
        message: 'La confirmation du mot de passe ne correspond pas.',
      });
    }
  });

type UserFormValues = z.infer<typeof userFormSchema>;

export function UsersPage() {
  const { profile: currentUser, hasPermission } = useAuth();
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
  const [scopesTarget, setScopesTarget] = useState<UserProfile | null>(null);
  const [nextLocalPassword, setNextLocalPassword] = useState('');
  const [confirmNextPassword, setConfirmNextPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const canManageScopes = hasPermission('roles:manage');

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
      isEditing: false,
      email: '',
      firstName: '',
      lastName: '',
      phone: '',
      isActive: true,
      roleCodes: ['SECRETARY'],
      localPassword: '',
      confirmLocalPassword: '',
    },
  });

  const openCreateModal = () => {
    setEditingUser(null);
    setFeedback(null);
    setModalError(null);
    setShowCreatePassword(false);
    form.reset({
      isEditing: false,
      email: '',
      firstName: '',
      lastName: '',
      phone: '',
      isActive: true,
      roleCodes: ['SECRETARY'],
      localPassword: '',
      confirmLocalPassword: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (user: UserProfile) => {
    setEditingUser(user);
    setFeedback(null);
    setModalError(null);
    setShowCreatePassword(false);
    form.reset({
      isEditing: true,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone ?? '',
      isActive: user.isActive,
      roleCodes: user.roles.map((r) => r.code),
      localPassword: '',
      confirmLocalPassword: '',
    });
    setModalOpen(true);
  };

  const handleAvatarUpload = async (userId: number, file: File | undefined) => {
    if (!file) return;
    setAvatarBusy(true);
    try {
      const dataUrl = await fileToResizedIconDataUrl(file);
      const updated = await apiFetch<{ id: number; avatarUrl: string | null }>(
        `/users/${userId}/avatar`,
        {
          method: 'PATCH',
          body: JSON.stringify({ avatarUrl: dataUrl }),
        }
      );
      setEditingUser((prev) => (prev && prev.id === userId ? { ...prev, avatarUrl: updated.avatarUrl } : prev));
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setFeedback({ type: 'success', text: 'Photo de profil mise à jour.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Impossible de téléverser la photo.',
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarDelete = async (userId: number) => {
    setAvatarBusy(true);
    try {
      await apiFetch(`/users/${userId}/avatar`, { method: 'DELETE' });
      setEditingUser((prev) => (prev && prev.id === userId ? { ...prev, avatarUrl: null } : prev));
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setFeedback({ type: 'success', text: 'Photo de profil supprimée.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Suppression impossible.',
      });
    } finally {
      setAvatarBusy(false);
    }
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
          localPassword: values.localPassword ?? '',
          confirmLocalPassword: values.confirmLocalPassword ?? '',
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-users-count'] });
      setModalError(null);
      setModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingUser
          ? 'Le compte utilisateur a été mis à jour.'
          : 'Le compte utilisateur a été créé.',
      });
    },
    onError: (err) => {
      setModalError(
        err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.'
      );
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
      setFeedback({
        type: 'success',
        text: updated.isActive
          ? `Le compte de ${updated.firstName} ${updated.lastName} est activé.`
          : `Le compte de ${updated.firstName} ${updated.lastName} est désactivé.`,
      });
    },
    onError: (err) => {
      setToggleTarget(null);
      setFeedback({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Action refusée.',
      });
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
      setFeedback({
        type: 'success',
        text: `Le compte de ${user.firstName} ${user.lastName} a été supprimé.`,
      });
    },
    onError: (err) => {
      setDeleteTarget(null);
      setFeedback({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Suppression impossible.',
      });
    },
  });

  const setLocalPasswordMutation = useMutation({
    mutationFn: async ({
      userId,
      password,
      confirmPassword,
    }: {
      userId: number;
      password: string;
      confirmPassword: string;
    }) =>
      apiFetch<void>(`/users/${userId}/local-password`, {
        method: 'PUT',
        body: JSON.stringify({ password, confirmPassword }),
      }),
    onSuccess: () => {
      const target = passwordTarget;
      setPasswordTarget(null);
      setNextLocalPassword('');
      setConfirmNextPassword('');
      setPasswordModalError(null);
      setFeedback({
        type: 'success',
        text: target
          ? `Mot de passe défini pour ${target.firstName} ${target.lastName}.`
          : 'Mot de passe enregistré.',
      });
    },
    onError: (err) => {
      setPasswordModalError(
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

  return (
    <AppLayout
      headerAction={
        canWrite ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Nouvel utilisateur
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Annuaire & Comptes utilisateurs
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Gérez les accès par rôle, pré-enregistrez le personnel et contrôlez l’activation des comptes.
            </p>
          </div>
          {usersQuery.data && (
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {usersQuery.data.pagination.total} compte(s) au total
            </p>
          )}
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-4 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline cursor-pointer"
            >
              Fermer
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-3.5 sm:p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Rechercher par nom, prénom ou adresse e-mail..."
              className="w-full pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-slate-900"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <select
              aria-label="Filtrer par rôle"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 min-h-[42px] sm:min-h-0 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Tous les rôles</option>
              {rolesQuery.data?.items.map((role) => (
                <option key={role.code} value={role.code}>
                  {role.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto no-scrollbar">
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
                  className={`flex-1 sm:flex-none px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {usersQuery.isLoading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : usersQuery.isError ? (
          <ErrorBanner
            message={
              usersQuery.error instanceof ApiClientError
                ? usersQuery.error.message
                : 'Impossible de charger la liste des utilisateurs.'
            }
            onRetry={() => usersQuery.refetch()}
          />
        ) : usersQuery.data && usersQuery.data.items.length === 0 ? (
          <EmptyState
            title="Aucun utilisateur trouvé"
            description="Modifiez vos filtres ou créez un nouveau compte utilisateur."
            action={
              canWrite ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                >
                  Créer un utilisateur
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {usersQuery.data?.items.map((user) => (
                <div key={user.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono break-all">
                        {user.email}
                        {user.phone ? ` · ${user.phone}` : ''}
                      </p>
                    </div>
                    <StatusIndicator active={user.isActive} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      {user.roles.length > 0
                        ? user.roles.map((r) => r.name).join(' · ')
                        : 'Aucun rôle attribué'}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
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
                      <button
                        type="button"
                        onClick={() => openEditModal(user)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordTarget(user);
                          setNextLocalPassword('');
                          setConfirmNextPassword('');
                          setShowResetPassword(false);
                          setPasswordModalError(null);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded-md cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Mot de passe
                      </button>
                      {currentUser?.id !== user.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => setToggleTarget(user)}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border rounded-md cursor-pointer ${
                              user.isActive
                                ? 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/50'
                                : 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                            }`}
                          >
                            {user.isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                Désactiver
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                Activer
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(user)}
                            aria-label={`Supprimer ${user.firstName} ${user.lastName}`}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center px-2.5 py-2 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Utilisateur</th>
                    <th className="py-3 px-4">Rôles attribués</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4">Dernière connexion</th>
                    {canWrite && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {usersQuery.data?.items.map((user) => (
                    <tr key={user.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {user.firstName} {user.lastName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {user.email}
                          {user.phone ? ` · ${user.phone}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                        {user.roles.length > 0
                          ? user.roles.map((r) => r.name).join(' · ')
                          : 'Aucun rôle attribué'}
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator active={user.isActive} />
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {user.lastLoginAt
                          ? new Date(user.lastLoginAt).toLocaleString('fr-FR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : 'Jamais connecté'}
                      </td>
                      {canWrite && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            {canManageScopes && (
                              <button
                                type="button"
                                onClick={() => setScopesTarget(user)}
                                title="Limiter le périmètre d’accès (cycle, niveau, classe)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 rounded cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Périmètres
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPasswordTarget(user);
                                setNextLocalPassword('');
                                setConfirmNextPassword('');
                                setShowResetPassword(false);
                                setPasswordModalError(null);
                              }}
                              title="Définir ou réinitialiser le mot de passe"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              Mot de passe
                            </button>
                            {currentUser?.id !== user.id && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setToggleTarget(user)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded cursor-pointer ${
                                    user.isActive
                                      ? 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/50'
                                      : 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                  }`}
                                >
                                  {user.isActive ? (
                                    <>
                                      <UserX className="w-3.5 h-3.5" />
                                      Désactiver
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3.5 h-3.5" />
                                      Activer
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(user)}
                                  aria-label={`Supprimer ${user.firstName} ${user.lastName}`}
                                  title="Supprimer le compte"
                                  className="inline-flex items-center justify-center p-1.5 text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {usersQuery.data && usersQuery.data.pagination.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono tabular-nums">
                  Page {usersQuery.data.pagination.page} / {usersQuery.data.pagination.totalPages}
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
                    disabled={page >= usersQuery.data.pagination.totalPages}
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl max-h-[92dvh] flex flex-col overflow-hidden animate-slide-up"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingUser ? 'Modifier le compte utilisateur' : 'Créer un compte utilisateur'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={form.handleSubmit((vals) => {
                setModalError(null);
                saveUserMutation.mutate(vals);
              })}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              {modalError && <ErrorBanner message={modalError} />}
              {editingUser && (
                <div className="flex items-center gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                  {editingUser.avatarUrl ? (
                    <img
                      src={editingUser.avatarUrl}
                      alt={`${editingUser.firstName} ${editingUser.lastName}`}
                      className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700/80 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center text-sm font-semibold shrink-0">
                      {editingUser.firstName[0]}
                      {editingUser.lastName[0]}
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        {avatarBusy ? 'Envoi...' : 'Changer photo'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={avatarBusy}
                          className="sr-only"
                          onChange={(e) => void handleAvatarUpload(editingUser.id, e.target.files?.[0])}
                        />
                      </label>
                      {editingUser.avatarUrl && (
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={() => void handleAvatarDelete(editingUser.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Retirer
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      PNG, JPEG, WebP ou GIF (max 400 Ko).
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Adresse e-mail professionnelle ou scolaire
                </label>
                <input
                  type="email"
                  disabled={Boolean(editingUser)}
                  {...form.register('email')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-100 dark:disabled:bg-slate-800/70 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {form.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {form.formState.errors.email.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prénom
                  </label>
                  <input
                    type="text"
                    {...form.register('firstName')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {form.formState.errors.firstName && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {form.formState.errors.firstName.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom
                  </label>
                  <input
                    type="text"
                    {...form.register('lastName')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {form.formState.errors.lastName && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {form.formState.errors.lastName.message}
                    </p>
                  )}
                </div>
              </div>

              {!editingUser && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Mot de passe * (10+ car., lettre et chiffre)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCreatePassword((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      {showCreatePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showCreatePassword ? 'Masquer' : 'Afficher'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Mot de passe *
                      </label>
                      <input
                        type={showCreatePassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        autoComplete="new-password"
                        {...form.register('localPassword')}
                        placeholder="Minimum 10 caractères"
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {form.formState.errors.localPassword && (
                        <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                          {form.formState.errors.localPassword.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Confirmer le mot de passe *
                      </label>
                      <input
                        type={showCreatePassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        autoComplete="new-password"
                        {...form.register('confirmLocalPassword')}
                        placeholder="Répéter le mot de passe"
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {form.formState.errors.confirmLocalPassword && (
                        <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                          {form.formState.errors.confirmLocalPassword.message}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Téléphone (optionnel)
                </label>
                <input
                  type="text"
                  {...form.register('phone')}
                  placeholder="+33 6 00 00 00 00"
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Rôles attribués
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {rolesQuery.data?.items.map((role) => {
                    const checked = watchedRoles.includes(role.code);
                    return (
                      <label
                        key={role.code}
                        className={`flex items-center gap-2.5 px-3 py-2 min-h-[42px] border rounded-md text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40 text-slate-900 dark:text-slate-100 font-medium'
                            : 'border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRoleInForm(role.code)}
                          className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 shrink-0"
                        />
                        <span className="truncate">{role.name}</span>
                      </label>
                    );
                  })}
                </div>
                {form.formState.errors.roleCodes && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {form.formState.errors.roleCodes.message}
                  </p>
                )}
              </div>

              <label className="flex items-center gap-2.5 pt-1 min-h-[38px] text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  {...form.register('isActive')}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 shrink-0"
                />
                <span>Compte actif (autorisé à se connecter)</span>
              </label>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveUserMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {saveUserMutation.isPending
                    ? 'Enregistrement...'
                    : editingUser
                    ? 'Enregistrer'
                    : 'Créer le compte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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

      {passwordTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4">
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={(e) => {
              e.preventDefault();
              setPasswordModalError(null);
              if (nextLocalPassword.length < 10) {
                setPasswordModalError('Le mot de passe doit contenir au moins 10 caractères.');
                return;
              }
              if (nextLocalPassword !== confirmNextPassword) {
                setPasswordModalError('La confirmation du mot de passe ne correspond pas.');
                return;
              }
              setLocalPasswordMutation.mutate({
                userId: passwordTarget.id,
                password: nextLocalPassword,
                confirmPassword: confirmNextPassword,
              });
            }}
            className="w-full max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl p-5 sm:p-6 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Définir le mot de passe
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {passwordTarget.firstName} {passwordTarget.lastName} ({passwordTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPasswordTarget(null);
                  setNextLocalPassword('');
                  setConfirmNextPassword('');
                  setPasswordModalError(null);
                }}
                aria-label="Fermer"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {passwordModalError && <ErrorBanner message={passwordModalError} />}

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nouveau mot de passe * (10+ car., lettre et chiffre)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer shrink-0"
                  >
                    {showResetPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showResetPassword ? 'Masquer' : 'Afficher'}
                  </button>
                </div>
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={10}
                  value={nextLocalPassword}
                  onChange={(e) => setNextLocalPassword(e.target.value)}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirmer le mot de passe *
                </label>
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={10}
                  value={confirmNextPassword}
                  onChange={(e) => setConfirmNextPassword(e.target.value)}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPasswordTarget(null);
                  setNextLocalPassword('');
                  setConfirmNextPassword('');
                  setPasswordModalError(null);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={nextLocalPassword.length < 10 || setLocalPasswordMutation.isPending}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md disabled:opacity-60 cursor-pointer"
              >
                {setLocalPasswordMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}
      <UserScopesModal user={scopesTarget} onClose={() => setScopesTarget(null)} />
    </AppLayout>
  );
}
