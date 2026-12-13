import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, FolderOpen, Link2, Plus, Search, Trash2, Unlink } from 'lucide-react';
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
  DetailDrawer,
  ErrorBanner,
  FormField,
  FormSection,
  Input,
  Modal,
  Select,
  TableSkeleton,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  GuardianItem,
  GuardianRelationship,
  PaginatedResponse,
  StudentItem,
} from '../../types/api.ts';

const guardianFormSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  phone: z.string().trim().min(5, 'Téléphone requis.').max(30),
  secondaryPhone: z.string().trim().max(30),
  email: z.union([z.string().trim().email('E-mail invalide.'), z.literal('')]),
  address: z.string().trim().max(240),
  profession: z.string().trim().max(100),
  initialStudentId: z.number().int().min(0),
  initialRelationship: z.enum(['FATHER', 'MOTHER', 'LEGAL_GUARDIAN', 'OTHER']),
});

const linkFormSchema = z.object({
  studentId: z.number().int().positive('Sélectionnez un élève.'),
  relationship: z.enum(['FATHER', 'MOTHER', 'LEGAL_GUARDIAN', 'OTHER']),
  isPrimaryContact: z.boolean(),
  hasLegalCustody: z.boolean(),
  canPickup: z.boolean(),
});

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  FATHER: 'Père',
  MOTHER: 'Mère',
  LEGAL_GUARDIAN: 'Tuteur légal',
  OTHER: 'Autre responsable',
};

export function GuardiansPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canWrite = hasPermission('guardians:write');
  const canReadStudents = hasPermission('students:read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGuardian, setEditingGuardian] = useState<GuardianItem | null>(null);
  const [drawerGuardianId, setDrawerGuardianId] = useState<number | null>(null);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GuardianItem | null>(null);

  const params = new URLSearchParams({
    page: String(page),
    limit: '15',
  });
  if (search.trim()) params.set('search', search.trim());

  const guardiansQuery = useQuery({
    queryKey: ['guardians', page, search],
    queryFn: () => apiFetch<PaginatedResponse<GuardianItem>>(`/guardians?${params.toString()}`),
  });

  const drawerGuardianQuery = useQuery({
    queryKey: ['guardian-detail', drawerGuardianId],
    queryFn: () => apiFetch<GuardianItem>(`/guardians/${drawerGuardianId}`),
    enabled: Boolean(drawerGuardianId),
  });

  const studentsLookupQuery = useQuery({
    queryKey: ['students-lookup-guardians'],
    queryFn: () => apiFetch<PaginatedResponse<StudentItem>>('/students?limit=100'),
    enabled: canReadStudents && (modalOpen || showLinkForm),
  });

  const form = useForm<z.infer<typeof guardianFormSchema>>({
    resolver: zodResolver(guardianFormSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      phone: '',
      secondaryPhone: '',
      email: '',
      address: '',
      profession: '',
      initialStudentId: 0,
      initialRelationship: 'LEGAL_GUARDIAN',
    },
  });

  const linkForm = useForm<z.infer<typeof linkFormSchema>>({
    resolver: zodResolver(linkFormSchema),
    defaultValues: {
      studentId: 0,
      relationship: 'LEGAL_GUARDIAN',
      isPrimaryContact: true,
      hasLegalCustody: true,
      canPickup: true,
    },
  });

  const saveMutation = useMutation({
    mutationFn: (vals: z.infer<typeof guardianFormSchema>) => {
      if (editingGuardian) {
        return apiFetch<GuardianItem>(`/guardians/${editingGuardian.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: vals.firstName,
            lastName: vals.lastName,
            phone: vals.phone,
            secondaryPhone: vals.secondaryPhone,
            email: vals.email,
            address: vals.address,
            profession: vals.profession,
          }),
        });
      }
      const payload: Record<string, unknown> = {
        firstName: vals.firstName,
        lastName: vals.lastName,
        phone: vals.phone,
        secondaryPhone: vals.secondaryPhone,
        email: vals.email,
        address: vals.address,
        profession: vals.profession,
      };
      if (vals.initialStudentId > 0) {
        payload.initialStudentLink = {
          studentId: vals.initialStudentId,
          relationship: vals.initialRelationship,
          isPrimaryContact: true,
          hasLegalCustody: true,
          canPickup: true,
        };
      }
      return apiFetch<GuardianItem>('/guardians', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['guardians'] });
      queryClient.invalidateQueries({ queryKey: ['guardian-detail', saved.id] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier'] });
      setModalOpen(false);
      toast.success(
        editingGuardian
          ? `Fiche de ${saved.firstName} ${saved.lastName} mise à jour.`
          : `Responsable légal ${saved.firstName} ${saved.lastName} créé.`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const linkStudentMutation = useMutation({
    mutationFn: (vals: z.infer<typeof linkFormSchema>) =>
      apiFetch<GuardianItem>(`/guardians/${drawerGuardianId}/students`, {
        method: 'POST',
        body: JSON.stringify(vals),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guardians'] });
      queryClient.invalidateQueries({ queryKey: ['guardian-detail', drawerGuardianId] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier'] });
      setShowLinkForm(false);
      toast.success('Élève rattaché au responsable légal.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Association refusée.');
    },
  });

  const unlinkStudentMutation = useMutation({
    mutationFn: (studentId: number) =>
      apiFetch<GuardianItem>(`/guardians/${drawerGuardianId}/students/${studentId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guardians'] });
      queryClient.invalidateQueries({ queryKey: ['guardian-detail', drawerGuardianId] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier'] });
      toast.success('Lien parent-élève retiré.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (guardian: GuardianItem) =>
      apiFetch<void>(`/guardians/${guardian.id}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, guardian) => {
      queryClient.invalidateQueries({ queryKey: ['guardians'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier'] });
      if (drawerGuardianId === guardian.id) {
        setDrawerGuardianId(null);
        setShowLinkForm(false);
      }
      setDeleteTarget(null);
      toast.success(`Responsable ${guardian.firstName} ${guardian.lastName} supprimé.`);
    },
    onError: (err) => {
      setDeleteTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const openCreate = () => {
    setEditingGuardian(null);
    form.reset({
      firstName: '',
      lastName: '',
      phone: '',
      secondaryPhone: '',
      email: '',
      address: '',
      profession: '',
      initialStudentId: 0,
      initialRelationship: 'LEGAL_GUARDIAN',
    });
    setModalOpen(true);
  };

  const openEdit = (g: GuardianItem) => {
    setEditingGuardian(g);
    form.reset({
      firstName: g.firstName,
      lastName: g.lastName,
      phone: g.phone,
      secondaryPhone: g.secondaryPhone,
      email: g.email,
      address: g.address,
      profession: g.profession,
      initialStudentId: 0,
      initialRelationship: 'LEGAL_GUARDIAN',
    });
    setModalOpen(true);
  };

  const openGuardianDrawer = (id: number) => {
    setShowLinkForm(false);
    setDrawerGuardianId(id);
  };

  const columns: DataTableColumn<GuardianItem>[] = [
    {
      key: 'name',
      header: 'Responsable légal',
      sortValue: (g) => `${g.lastName} ${g.firstName}`,
      render: (g) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar firstName={g.firstName} lastName={g.lastName} size="sm" />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--ui-text)] truncate">
              {g.lastName} {g.firstName}
            </p>
            <p className="text-xs text-[var(--ui-text-secondary)] truncate">
              {g.profession || 'Responsable légal'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Coordonnées',
      render: (g) => (
        <div className="text-xs min-w-0">
          <p className="font-mono text-[var(--ui-text)] tabular-nums">{g.phone}</p>
          <p className="text-[var(--ui-text-secondary)] truncate max-w-xs">
            {g.email || g.secondaryPhone || '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Élèves rattachés',
      sortValue: (g) => g.students.length,
      render: (g) =>
        g.students.length === 0 ? (
          <span className="text-xs text-[var(--ui-text-secondary)]">Aucun élève lié</span>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {g.students.map((s) => (
              <Badge key={s.studentId} variant="neutral">
                {s.firstName} {s.lastName}
                {s.currentClassName ? ` · ${s.currentClassName}` : ''}
              </Badge>
            ))}
          </div>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (g) => (
        <div
          className="inline-flex items-center gap-1.5 justify-end"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="xs"
            variant="secondary"
            leftIcon={<FolderOpen className="w-3.5 h-3.5" />}
            onClick={() => openGuardianDrawer(g.id)}
          >
            Enfants ({g.students.length})
          </Button>
          {canWrite && (
            <>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => openEdit(g)}
              >
                Modifier
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Supprimer ${g.firstName} ${g.lastName}`}
                title="Supprimer le responsable"
                onClick={() => setDeleteTarget(g)}
                className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <AppLayout
      title="Parents & Responsables légaux"
      subtitle="Centralisez les coordonnées des familles, contacts d’urgence, autorisations parentales et rattachements multi-enfants."
      actions={
        canWrite ? (
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Nouveau responsable
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-3.5 sm:p-4">
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search className="w-4 h-4" />}
              placeholder="Rechercher par nom, prénom, téléphone ou e-mail..."
            />
          </CardContent>
        </Card>

        {guardiansQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger les parents et responsables légaux."
            onRetry={() => guardiansQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={guardiansQuery.data?.items ?? []}
            columns={columns}
            getRowKey={(g) => g.id}
            isLoading={guardiansQuery.isLoading}
            skeletonRows={6}
            onRowClick={(g) => openGuardianDrawer(g.id)}
            emptyTitle="Aucun responsable légal enregistré"
            emptyDescription="Ajoutez les parents ou tuteurs et rattachez-les à un ou plusieurs élèves."
            emptyAction={
              canWrite ? (
                <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
                  Ajouter un parent / tuteur
                </Button>
              ) : undefined
            }
            pagination={
              guardiansQuery.data
                ? {
                    page: guardiansQuery.data.pagination.page,
                    totalPages: guardiansQuery.data.pagination.totalPages,
                    total: guardiansQuery.data.pagination.total,
                    limit: 15,
                    itemLabel: 'responsable(s)',
                    onPageChange: setPage,
                  }
                : undefined
            }
            renderMobileCard={(g) => (
              <div className="space-y-3" onClick={() => openGuardianDrawer(g.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar firstName={g.firstName} lastName={g.lastName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--ui-text)] truncate">
                        {g.lastName} {g.firstName}
                      </p>
                      <p className="text-xs text-[var(--ui-text-secondary)]">
                        {g.profession || 'Responsable légal'}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[var(--ui-text)] tabular-nums shrink-0">
                    {g.phone}
                  </span>
                </div>

                {g.email && (
                  <p className="text-xs text-[var(--ui-text-secondary)] truncate">{g.email}</p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {g.students.length === 0 ? (
                    <span className="text-xs text-[var(--ui-text-secondary)]">Aucun élève lié</span>
                  ) : (
                    g.students.map((s) => (
                      <Badge key={s.studentId} variant="neutral">
                        {s.firstName} {s.lastName}
                        {s.currentClassName ? ` (${s.currentClassName})` : ''}
                      </Badge>
                    ))
                  )}
                </div>

                <div
                  className="flex items-center gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    leftIcon={<FolderOpen className="w-3.5 h-3.5" />}
                    onClick={() => openGuardianDrawer(g.id)}
                  >
                    Enfants ({g.students.length})
                  </Button>
                  {canWrite && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                        onClick={() => openEdit(g)}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Supprimer ${g.firstName} ${g.lastName}`}
                        onClick={() => setDeleteTarget(g)}
                        className="text-red-600 dark:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          />
        )}
      </div>

      {/* Panneau latéral Fiche Parent & Enfants rattachés */}
      <DetailDrawer
        open={Boolean(drawerGuardianId)}
        onClose={() => {
          setDrawerGuardianId(null);
          setShowLinkForm(false);
        }}
        title={
          drawerGuardianQuery.data
            ? `${drawerGuardianQuery.data.lastName} ${drawerGuardianQuery.data.firstName}`
            : 'Fiche responsable légal'
        }
        subtitle={
          drawerGuardianQuery.data
            ? `${drawerGuardianQuery.data.phone}${
                drawerGuardianQuery.data.profession
                  ? ` · ${drawerGuardianQuery.data.profession}`
                  : ''
              }`
            : 'Chargement...'
        }
        footer={
          drawerGuardianQuery.data && canWrite ? (
            <>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />}
                onClick={() => setDeleteTarget(drawerGuardianQuery.data!)}
                className="text-red-600 dark:text-red-400"
              >
                Supprimer
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openEdit(drawerGuardianQuery.data!)}
              >
                Modifier les coordonnées
              </Button>
            </>
          ) : undefined
        }
      >
        {drawerGuardianQuery.isLoading ? (
          <TableSkeleton rows={3} cols={2} />
        ) : drawerGuardianQuery.data ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 text-xs pb-5 border-b border-[var(--ui-border)]">
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  Téléphone principal
                </span>
                <span className="font-mono font-medium text-[var(--ui-text)] tabular-nums">
                  {drawerGuardianQuery.data.phone}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  Téléphone secondaire
                </span>
                <span className="font-mono font-medium text-[var(--ui-text)] tabular-nums">
                  {drawerGuardianQuery.data.secondaryPhone || '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">E-mail</span>
                <span className="font-medium text-[var(--ui-text)] break-all">
                  {drawerGuardianQuery.data.email || '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">Profession</span>
                <span className="font-medium text-[var(--ui-text)]">
                  {drawerGuardianQuery.data.profession || '—'}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">Adresse</span>
                <span className="font-medium text-[var(--ui-text)]">
                  {drawerGuardianQuery.data.address || '—'}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                  Élèves rattachés ({drawerGuardianQuery.data.students.length})
                </h3>
                {canWrite && canReadStudents && (
                  <Button
                    size="xs"
                    variant="ghost"
                    leftIcon={<Link2 className="w-3.5 h-3.5" />}
                    onClick={() => {
                      linkForm.reset({
                        studentId: 0,
                        relationship: 'LEGAL_GUARDIAN',
                        isPrimaryContact: true,
                        hasLegalCustody: true,
                        canPickup: true,
                      });
                      setShowLinkForm(true);
                    }}
                    className="text-indigo-600 dark:text-indigo-400"
                  >
                    Associer un élève
                  </Button>
                )}
              </div>

              {showLinkForm && (
                <form
                  onSubmit={linkForm.handleSubmit((vals) => linkStudentMutation.mutate(vals))}
                  className="p-4 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label="Élève"
                      required
                      error={linkForm.formState.errors.studentId?.message}
                    >
                      <Select
                        controlSize="sm"
                        {...linkForm.register('studentId', { valueAsNumber: true })}
                      >
                        <option value={0}>Choisir un élève...</option>
                        {studentsLookupQuery.data?.items.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.lastName} {st.firstName} ({st.matricule})
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField label="Lien de parenté">
                      <Select controlSize="sm" {...linkForm.register('relationship')}>
                        <option value="MOTHER">Mère</option>
                        <option value="FATHER">Père</option>
                        <option value="LEGAL_GUARDIAN">Tuteur légal</option>
                        <option value="OTHER">Autre responsable</option>
                      </Select>
                    </FormField>
                  </div>

                  <div className="flex flex-wrap gap-4 text-xs text-[var(--ui-text)]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-indigo-600 rounded"
                        {...linkForm.register('isPrimaryContact')}
                      />
                      <span>Contact principal</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-indigo-600 rounded"
                        {...linkForm.register('hasLegalCustody')}
                      />
                      <span>Autorité parentale</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-indigo-600 rounded"
                        {...linkForm.register('canPickup')}
                      />
                      <span>Autorisé à récupérer</span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => setShowLinkForm(false)}
                    >
                      Annuler
                    </Button>
                    <Button
                      size="xs"
                      type="submit"
                      loading={linkStudentMutation.isPending}
                    >
                      Valider le lien
                    </Button>
                  </div>
                </form>
              )}

              {drawerGuardianQuery.data.students.length === 0 ? (
                <p className="text-xs text-[var(--ui-text-secondary)] py-5 border border-dashed border-[var(--ui-border)] rounded-xl text-center">
                  Aucun élève rattaché pour le moment.
                </p>
              ) : (
                <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-xl bg-[var(--ui-surface)] overflow-hidden">
                  {drawerGuardianQuery.data.students.map((st) => (
                    <div
                      key={st.studentId}
                      className="p-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--ui-text)]">
                          {st.lastName} {st.firstName}{' '}
                          <span className="font-mono font-normal text-[var(--ui-text-secondary)]">
                            ({st.matricule})
                          </span>
                        </p>
                        <p className="text-[var(--ui-text-secondary)] mt-0.5">
                          {RELATIONSHIP_LABELS[st.relationship]} ·{' '}
                          {st.currentClassName ?? 'Non affecté'}
                          {st.isPrimaryContact ? ' · Contact principal' : ''}
                        </p>
                      </div>
                      {canWrite && (
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={unlinkStudentMutation.isPending}
                          onClick={() => unlinkStudentMutation.mutate(st.studentId)}
                          leftIcon={<Unlink className="w-3.5 h-3.5" />}
                          className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          Dissocier
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </DetailDrawer>

      {/* Modal Parent */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingGuardian
            ? `Modifier ${editingGuardian.firstName} ${editingGuardian.lastName}`
            : 'Nouveau responsable légal'
        }
        subtitle="Coordonnées familiales et rattachement initial aux dossiers élèves."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button
              type="submit"
              form="guardian-form"
              loading={saveMutation.isPending}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="guardian-form"
          onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
          className="space-y-5"
        >
          <FormSection title="Identité & Coordonnées">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Téléphone principal"
                required
                error={form.formState.errors.phone?.message}
              >
                <Input
                  type="tel"
                  hasError={Boolean(form.formState.errors.phone)}
                  {...form.register('phone')}
                />
              </FormField>
              <FormField label="Téléphone secondaire">
                <Input type="tel" {...form.register('secondaryPhone')} />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="E-mail" error={form.formState.errors.email?.message}>
                <Input
                  type="email"
                  hasError={Boolean(form.formState.errors.email)}
                  {...form.register('email')}
                />
              </FormField>
              <FormField label="Profession">
                <Input type="text" {...form.register('profession')} />
              </FormField>
            </div>

            <FormField label="Adresse">
              <Input type="text" {...form.register('address')} />
            </FormField>
          </FormSection>

          {!editingGuardian && canReadStudents && (
            <div className="p-4 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl space-y-3">
              <p className="text-xs font-semibold text-[var(--ui-text)]">
                Associer directement un élève (optionnel)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select {...form.register('initialStudentId', { valueAsNumber: true })}>
                  <option value={0}>Aucun pour l’instant</option>
                  {studentsLookupQuery.data?.items.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.lastName} {st.firstName} ({st.matricule})
                    </option>
                  ))}
                </Select>
                <Select {...form.register('initialRelationship')}>
                  <option value="MOTHER">Mère</option>
                  <option value="FATHER">Père</option>
                  <option value="LEGAL_GUARDIAN">Tuteur légal</option>
                  <option value="OTHER">Autre responsable</option>
                </Select>
              </div>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Supprimer ${deleteTarget.firstName} ${deleteTarget.lastName} ?`
            : 'Supprimer le responsable ?'
        }
        description="La fiche responsable légal et ses liens de rattachement aux élèves seront supprimés définitivement. Les dossiers élèves ne sont pas supprimés."
        confirmLabel="Supprimer définitivement"
        danger
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}
