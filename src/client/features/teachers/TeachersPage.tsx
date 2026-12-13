import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, FolderOpen, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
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
  StatusIndicator,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { ContractType, PaginatedResponse, TeacherItem } from '../../types/api.ts';

const teacherFormSchema = z.object({
  employeeCode: z.string().trim().max(40),
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  email: z.string().trim().email('E-mail valide requis.'),
  phone: z.string().trim().max(30),
  specialty: z.string().trim().min(2, 'Spécialité requise.').max(100),
  qualification: z.string().trim().max(100),
  contractType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME']),
  hireDate: z.string(),
  isActive: z.boolean(),
});

const CONTRACT_LABELS: Record<ContractType, string> = {
  PERMANENT: 'Titulaire',
  CONTRACT: 'Contractuel',
  PART_TIME: 'Vacataire',
};

const CONTRACT_BADGE_VARIANT: Record<ContractType, 'primary' | 'info' | 'neutral'> = {
  PERMANENT: 'primary',
  CONTRACT: 'info',
  PART_TIME: 'neutral',
};

export function TeachersPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = hasPermission('teachers:write');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherItem | null>(null);
  const [drawerTeacher, setDrawerTeacher] = useState<TeacherItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeacherItem | null>(null);

  const params = new URLSearchParams({
    page: String(page),
    limit: '15',
  });
  if (search.trim()) params.set('search', search.trim());
  if (specialtyFilter.trim()) params.set('specialty', specialtyFilter.trim());
  if (statusFilter !== 'all') params.set('isActive', statusFilter);

  const teachersQuery = useQuery({
    queryKey: ['teachers', page, search, specialtyFilter, statusFilter],
    queryFn: () => apiFetch<PaginatedResponse<TeacherItem>>(`/teachers?${params.toString()}`),
  });

  // Deep link (?teacherId=...)
  const paramTeacherId = Number(searchParams.get('teacherId'));
  const deepLinkedTeacherQuery = useQuery({
    queryKey: ['teacher-detail', paramTeacherId],
    queryFn: () => apiFetch<TeacherItem>(`/teachers/${paramTeacherId}`),
    enabled: Number.isInteger(paramTeacherId) && paramTeacherId > 0,
  });

  useEffect(() => {
    if (deepLinkedTeacherQuery.data) {
      setDrawerTeacher(deepLinkedTeacherQuery.data);
      setSearchParams({}, { replace: true });
    }
  }, [deepLinkedTeacherQuery.data, setSearchParams]);

  const form = useForm<z.infer<typeof teacherFormSchema>>({
    resolver: zodResolver(teacherFormSchema),
    defaultValues: {
      employeeCode: '',
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      specialty: '',
      qualification: '',
      contractType: 'PERMANENT',
      hireDate: '',
      isActive: true,
    },
  });

  const saveMutation = useMutation({
    mutationFn: (vals: z.infer<typeof teacherFormSchema>) => {
      const payload = {
        ...vals,
        employeeCode: vals.employeeCode.trim() || undefined,
        hireDate: vals.hireDate.trim() || null,
      };
      if (editingTeacher) {
        return apiFetch<TeacherItem>(`/teachers/${editingTeacher.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<TeacherItem>('/teachers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      if (drawerTeacher?.id === saved.id) setDrawerTeacher(saved);
      setModalOpen(false);
      toast.success(
        editingTeacher
          ? `Fiche de ${saved.firstName} ${saved.lastName} mise à jour.`
          : `Enseignant ${saved.firstName} ${saved.lastName} enregistré (${saved.employeeCode}).`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (teacher: TeacherItem) =>
      apiFetch<void>(`/teachers/${teacher.id}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, teacher) => {
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      if (drawerTeacher?.id === teacher.id) setDrawerTeacher(null);
      setDeleteTarget(null);
      toast.success(`Enseignant ${teacher.firstName} ${teacher.lastName} supprimé.`);
    },
    onError: (err) => {
      setDeleteTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const openCreate = () => {
    setEditingTeacher(null);
    form.reset({
      employeeCode: '',
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      specialty: '',
      qualification: '',
      contractType: 'PERMANENT',
      hireDate: new Date().toISOString().slice(0, 10),
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (t: TeacherItem) => {
    setEditingTeacher(t);
    form.reset({
      employeeCode: t.employeeCode,
      firstName: t.firstName,
      lastName: t.lastName,
      email: t.email,
      phone: t.phone,
      specialty: t.specialty,
      qualification: t.qualification,
      contractType: t.contractType,
      hireDate: t.hireDate ?? '',
      isActive: t.isActive,
    });
    setModalOpen(true);
  };

  const columns: DataTableColumn<TeacherItem>[] = [
    {
      key: 'name',
      header: 'Enseignant',
      sortValue: (t) => `${t.lastName} ${t.firstName}`,
      render: (t) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar firstName={t.firstName} lastName={t.lastName} size="sm" />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--ui-text)] truncate">
              {t.lastName} {t.firstName}
            </p>
            <p className="text-xs text-[var(--ui-text-secondary)] truncate">{t.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'employeeCode',
      header: 'Matricule',
      sortValue: (t) => t.employeeCode,
      render: (t) => (
        <span className="font-mono text-xs font-semibold text-[var(--ui-text)] tabular-nums whitespace-nowrap">
          {t.employeeCode}
        </span>
      ),
    },
    {
      key: 'specialty',
      header: 'Spécialité',
      sortValue: (t) => t.specialty,
      render: (t) => (
        <div className="text-xs">
          <p className="font-medium text-[var(--ui-text)]">{t.specialty}</p>
          {t.qualification && (
            <p className="text-[var(--ui-text-secondary)]">{t.qualification}</p>
          )}
        </div>
      ),
    },
    {
      key: 'contractType',
      header: 'Contrat',
      sortValue: (t) => CONTRACT_LABELS[t.contractType],
      render: (t) => (
        <Badge variant={CONTRACT_BADGE_VARIANT[t.contractType]}>
          {CONTRACT_LABELS[t.contractType]}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      sortValue: (t) => (t.isActive ? 1 : 0),
      render: (t) => <StatusIndicator active={t.isActive} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (t) => (
        <div
          className="inline-flex items-center gap-1.5 justify-end"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="xs"
            variant="secondary"
            leftIcon={<FolderOpen className="w-3.5 h-3.5" />}
            onClick={() => setDrawerTeacher(t)}
          >
            Fiche
          </Button>
          {canWrite && (
            <>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => openEdit(t)}
              >
                Modifier
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Supprimer ${t.firstName} ${t.lastName}`}
                title="Supprimer l’enseignant"
                onClick={() => setDeleteTarget(t)}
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
      title="Corps enseignant"
      subtitle="Répertoire des professeurs, spécialités disciplinaires, types de contrats et coordonnées professionnelles."
      actions={
        canWrite ? (
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Nouvel enseignant
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-3.5 sm:p-4 flex flex-col md:flex-row gap-3">
            <div className="flex-1 min-w-0">
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                leftIcon={<Search className="w-4 h-4" />}
                placeholder="Rechercher par code (ENS-...), nom, prénom ou e-mail..."
              />
            </div>

            <Input
              type="text"
              value={specialtyFilter}
              onChange={(e) => {
                setSpecialtyFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrer par spécialité..."
              className="md:w-56"
            />

            <Select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'true' | 'false');
                setPage(1);
              }}
              className="md:w-44"
            >
              <option value="all">Tous les statuts</option>
              <option value="true">Actifs uniquement</option>
              <option value="false">Désactivés</option>
            </Select>
          </CardContent>
        </Card>

        {teachersQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger la liste des enseignants."
            onRetry={() => teachersQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={teachersQuery.data?.items ?? []}
            columns={columns}
            getRowKey={(t) => t.id}
            isLoading={teachersQuery.isLoading}
            skeletonRows={6}
            onRowClick={(t) => setDrawerTeacher(t)}
            emptyTitle="Aucun enseignant enregistré"
            emptyDescription="Ajoutez les membres du corps enseignant afin de préparer l’attribution des matières et emplois du temps."
            emptyAction={
              canWrite ? (
                <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
                  Ajouter un enseignant
                </Button>
              ) : undefined
            }
            pagination={
              teachersQuery.data
                ? {
                    page: teachersQuery.data.pagination.page,
                    totalPages: teachersQuery.data.pagination.totalPages,
                    total: teachersQuery.data.pagination.total,
                    limit: 15,
                    itemLabel: 'enseignant(s)',
                    onPageChange: setPage,
                  }
                : undefined
            }
            renderMobileCard={(t) => (
              <div className="space-y-3" onClick={() => setDrawerTeacher(t)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar firstName={t.firstName} lastName={t.lastName} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--ui-text)] truncate">
                        {t.lastName} {t.firstName}
                      </p>
                      <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                        {t.employeeCode} · {CONTRACT_LABELS[t.contractType]}
                      </p>
                    </div>
                  </div>
                  <StatusIndicator active={t.isActive} />
                </div>

                <div className="text-xs text-[var(--ui-text-secondary)] space-y-0.5">
                  <p className="font-medium text-[var(--ui-text)]">
                    {t.specialty}
                    {t.qualification ? ` · ${t.qualification}` : ''}
                  </p>
                  <p className="truncate">{t.email}</p>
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
                    onClick={() => setDrawerTeacher(t)}
                  >
                    Fiche
                  </Button>
                  {canWrite && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                        onClick={() => openEdit(t)}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Supprimer ${t.firstName} ${t.lastName}`}
                        onClick={() => setDeleteTarget(t)}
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

      {/* Panneau latéral Fiche Enseignant */}
      <DetailDrawer
        open={Boolean(drawerTeacher)}
        onClose={() => setDrawerTeacher(null)}
        title={
          drawerTeacher
            ? `${drawerTeacher.lastName} ${drawerTeacher.firstName}`
            : 'Fiche enseignant'
        }
        subtitle={
          drawerTeacher
            ? `${drawerTeacher.employeeCode} · ${drawerTeacher.specialty}`
            : undefined
        }
        footer={
          drawerTeacher && canWrite ? (
            <>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />}
                onClick={() => setDeleteTarget(drawerTeacher)}
                className="text-red-600 dark:text-red-400"
              >
                Supprimer
              </Button>
              <Button size="sm" onClick={() => openEdit(drawerTeacher)}>
                Modifier la fiche
              </Button>
            </>
          ) : undefined
        }
      >
        {drawerTeacher && (
          <div className="space-y-6">
            <div className="flex items-center gap-4 pb-5 border-b border-[var(--ui-border)]">
              <Avatar
                firstName={drawerTeacher.firstName}
                lastName={drawerTeacher.lastName}
                size="lg"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={CONTRACT_BADGE_VARIANT[drawerTeacher.contractType]}>
                    {CONTRACT_LABELS[drawerTeacher.contractType]}
                  </Badge>
                  <StatusIndicator active={drawerTeacher.isActive} />
                </div>
                <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                  Matricule {drawerTeacher.employeeCode}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs pb-5 border-b border-[var(--ui-border)]">
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  E-mail professionnel
                </span>
                <span className="font-medium text-[var(--ui-text)] break-all">
                  {drawerTeacher.email}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">Téléphone</span>
                <span className="font-mono font-medium text-[var(--ui-text)] tabular-nums">
                  {drawerTeacher.phone || '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">Spécialité</span>
                <span className="font-medium text-[var(--ui-text)]">
                  {drawerTeacher.specialty}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  Qualification / Grade
                </span>
                <span className="font-medium text-[var(--ui-text)]">
                  {drawerTeacher.qualification || '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  Type de contrat
                </span>
                <span className="font-medium text-[var(--ui-text)]">
                  {CONTRACT_LABELS[drawerTeacher.contractType]}
                </span>
              </div>
              <div>
                <span className="text-[var(--ui-text-secondary)] block mb-0.5">
                  Date d’embauche
                </span>
                <span className="font-mono font-medium text-[var(--ui-text)] tabular-nums">
                  {drawerTeacher.hireDate || '—'}
                </span>
              </div>
            </div>

            <div className="p-4 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl">
              <h3 className="text-xs font-semibold text-[var(--ui-text)]">
                Matières & Classes attribuées
              </h3>
              <p className="mt-1 text-xs text-[var(--ui-text-secondary)] leading-relaxed">
                Consultez et gérez les affectations par matière et par classe depuis la page Matières & Programmes.
              </p>
            </div>
          </div>
        )}
      </DetailDrawer>

      {/* Modal Enseignant */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingTeacher
            ? `Modifier ${editingTeacher.firstName} ${editingTeacher.lastName}`
            : 'Nouvel enseignant'
        }
        subtitle="Renseignez l’état civil professionnel, la spécialité et les modalités de contrat."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button
              type="submit"
              form="teacher-form"
              loading={saveMutation.isPending}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="teacher-form"
          onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
          className="space-y-5"
        >
          <FormSection title="Identité & Contact">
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
                label="E-mail professionnel"
                required
                error={form.formState.errors.email?.message}
              >
                <Input
                  type="email"
                  hasError={Boolean(form.formState.errors.email)}
                  {...form.register('email')}
                />
              </FormField>
              <FormField label="Téléphone">
                <Input type="tel" {...form.register('phone')} />
              </FormField>
            </div>
          </FormSection>

          <FormSection title="Affectation disciplinaire & Contrat">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Spécialité principale"
                required
                error={form.formState.errors.specialty?.message}
              >
                <Input
                  type="text"
                  placeholder="ex: Mathématiques, Lettres modernes"
                  hasError={Boolean(form.formState.errors.specialty)}
                  {...form.register('specialty')}
                />
              </FormField>
              <FormField label="Qualification / Grade">
                <Input
                  type="text"
                  placeholder="ex: Agrégé, Certifié CAPES"
                  {...form.register('qualification')}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField label="Matricule interne">
                <Input
                  type="text"
                  disabled={Boolean(editingTeacher)}
                  placeholder="Auto (ENS-...)"
                  className="font-mono"
                  {...form.register('employeeCode')}
                />
              </FormField>
              <FormField label="Contrat">
                <Select {...form.register('contractType')}>
                  <option value="PERMANENT">Titulaire</option>
                  <option value="CONTRACT">Contractuel</option>
                  <option value="PART_TIME">Vacataire</option>
                </Select>
              </FormField>
              <FormField label="Date d’embauche">
                <Input type="date" className="font-mono" {...form.register('hireDate')} />
              </FormField>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer pt-1">
              <input
                type="checkbox"
                {...form.register('isActive')}
                className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600"
              />
              <span>Enseignant actuellement en exercice dans l’établissement</span>
            </label>
          </FormSection>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Supprimer ${deleteTarget.firstName} ${deleteTarget.lastName} ?`
            : 'Supprimer l’enseignant ?'
        }
        description="La fiche enseignant sera supprimée définitivement. Les matières qui lui étaient attribuées dans les classes resteront actives avec le statut « Non affecté »."
        confirmLabel="Supprimer définitivement"
        danger
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}
