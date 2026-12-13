import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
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
  Input,
  Modal,
  Select,
  StatusIndicator,
  TableSkeleton,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  ClassItem,
  ClassRosterStudent,
  ClassroomItem,
  LevelItem,
  PaginatedResponse,
  SeriesItem,
} from '../../types/api.ts';

const classFormSchema = z.object({
  name: z.string().trim().min(2, 'Nom requis (ex: 6e A).').max(60),
  academicYearId: z.number().int().positive('Année scolaire requise.'),
  levelId: z.number().int().positive('Niveau requis.'),
  seriesId: z.number().int().positive().nullable().optional(),
  classroomId: z.number().int().positive().nullable().optional(),
  capacity: z.number().int().min(1, 'Capacité minimale 1').max(200),
});

const levelFormSchema = z.object({
  code: z.string().trim().min(1, 'Code requis.').max(20),
  name: z.string().trim().min(2, 'Nom requis.').max(80),
  cycle: z.enum(['COLLEGE', 'LYCEE']),
  orderIndex: z.number().int().min(1).max(50),
});

const seriesFormSchema = z.object({
  code: z.string().trim().min(1, 'Code requis.').max(20),
  name: z.string().trim().min(2, 'Nom requis.').max(80),
  description: z.string().trim().max(240),
});

const classroomFormSchema = z.object({
  code: z.string().trim().min(1, 'Code requis.').max(30),
  name: z.string().trim().min(2, 'Nom requis.').max(80),
  building: z.string().trim().min(1, 'Bâtiment requis.').max(80),
  capacity: z.number().int().min(1).max(500),
  roomType: z.enum(['CLASSROOM', 'LAB', 'IT_ROOM', 'EXAM_HALL']),
  isActive: z.boolean(),
});

const ROOM_TYPE_LABELS: Record<ClassroomItem['roomType'], string> = {
  CLASSROOM: 'Salle de cours',
  LAB: 'Laboratoire',
  IT_ROOM: 'Salle informatique',
  EXAM_HALL: 'Salle d’examen',
};

export function ClassesPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canManage = hasPermission('classes:manage');

  const [tab, setTab] = useState<'classes' | 'levels' | 'series' | 'classrooms'>('classes');
  const [page, setPage] = useState(1);
  const [yearFilter, setYearFilter] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ClassItem | null>(null);
  const [rosterTarget, setRosterTarget] = useState<ClassItem | null>(null);

  const [levelModalOpen, setLevelModalOpen] = useState(false);
  const [editingLevel, setEditingLevel] = useState<LevelItem | null>(null);

  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [editingSeries, setEditingSeries] = useState<SeriesItem | null>(null);

  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<ClassroomItem | null>(null);

  const [deleteClassTarget, setDeleteClassTarget] = useState<ClassItem | null>(null);
  const [forceDeleteClassWarning, setForceDeleteClassWarning] = useState<string | null>(null);
  const [forceDeleteClassConfirm, setForceDeleteClassConfirm] = useState(false);
  const [deleteLevelTarget, setDeleteLevelTarget] = useState<LevelItem | null>(null);
  const [deleteSeriesTarget, setDeleteSeriesTarget] = useState<SeriesItem | null>(null);
  const [deleteRoomTarget, setDeleteRoomTarget] = useState<ClassroomItem | null>(null);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
  });

  const levelsQuery = useQuery({
    queryKey: ['levels'],
    queryFn: () => apiFetch<{ items: LevelItem[] }>('/classes/levels'),
  });

  const seriesQuery = useQuery({
    queryKey: ['series'],
    queryFn: () => apiFetch<{ items: SeriesItem[] }>('/classes/series'),
  });

  const classroomsQuery = useQuery({
    queryKey: ['classrooms'],
    queryFn: () => apiFetch<{ items: ClassroomItem[] }>('/classes/classrooms'),
  });

  const classParams = new URLSearchParams({
    page: String(page),
    limit: '15',
    includeArchived: String(includeArchived),
  });
  if (yearFilter) classParams.set('academicYearId', yearFilter);
  if (levelFilter) classParams.set('levelId', levelFilter);
  if (search.trim()) classParams.set('search', search.trim());

  const classesQuery = useQuery({
    queryKey: ['classes', page, yearFilter, levelFilter, search, includeArchived],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>(`/classes?${classParams.toString()}`),
  });

  const rosterQuery = useQuery({
    queryKey: ['class-roster', rosterTarget?.id],
    queryFn: () =>
      apiFetch<{ classInfo: ClassItem; students: ClassRosterStudent[] }>(
        `/classes/${rosterTarget!.id}/students`
      ),
    enabled: Boolean(rosterTarget),
  });

  const classForm = useForm<z.infer<typeof classFormSchema>>({
    resolver: zodResolver(classFormSchema),
    defaultValues: {
      name: '',
      academicYearId: 0,
      levelId: 0,
      seriesId: null,
      classroomId: null,
      capacity: 35,
    },
  });

  const levelForm = useForm<z.infer<typeof levelFormSchema>>({
    resolver: zodResolver(levelFormSchema),
    defaultValues: { code: '', name: '', cycle: 'COLLEGE', orderIndex: 1 },
  });

  const seriesForm = useForm<z.infer<typeof seriesFormSchema>>({
    resolver: zodResolver(seriesFormSchema),
    defaultValues: { code: '', name: '', description: '' },
  });

  const roomForm = useForm<z.infer<typeof classroomFormSchema>>({
    resolver: zodResolver(classroomFormSchema),
    defaultValues: {
      code: '',
      name: '',
      building: 'Bâtiment principal',
      capacity: 35,
      roomType: 'CLASSROOM',
      isActive: true,
    },
  });

  const seedLevelsMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ items: LevelItem[] }>('/classes/levels/seed-defaults', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['levels'] });
      toast.success('Les niveaux standards (6e à Terminale) ont été initialisés.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur d’initialisation.'),
  });

  const seedSeriesMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ items: SeriesItem[] }>('/classes/series/seed-defaults', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['series'] });
      toast.success('Les séries standards (Générale, L, ES, S) ont été initialisées.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur d’initialisation.'),
  });

  const saveClassMutation = useMutation({
    mutationFn: (vals: z.infer<typeof classFormSchema>) => {
      if (editingClass) {
        return apiFetch<ClassItem>(`/classes/${editingClass.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: vals.name,
            levelId: vals.levelId,
            seriesId: vals.seriesId || null,
            classroomId: vals.classroomId || null,
            capacity: vals.capacity,
          }),
        });
      }
      return apiFetch<ClassItem>('/classes', {
        method: 'POST',
        body: JSON.stringify({
          ...vals,
          seriesId: vals.seriesId || null,
          classroomId: vals.classroomId || null,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      setClassModalOpen(false);
      toast.success(editingClass ? 'Classe mise à jour.' : 'Classe créée.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.'),
  });

  const archiveClassMutation = useMutation({
    mutationFn: (cls: ClassItem) =>
      apiFetch<ClassItem>(`/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !cls.isArchived }),
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      setArchiveTarget(null);
      toast.success(
        updated.isArchived
          ? `Classe « ${updated.name} » archivée.`
          : `Classe « ${updated.name} » restaurée.`
      );
    },
    onError: (err) => {
      setArchiveTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const saveLevelMutation = useMutation({
    mutationFn: (vals: z.infer<typeof levelFormSchema>) =>
      editingLevel
        ? apiFetch(`/classes/levels/${editingLevel.id}`, {
            method: 'PATCH',
            body: JSON.stringify(vals),
          })
        : apiFetch('/classes/levels', { method: 'POST', body: JSON.stringify(vals) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['levels'] });
      setLevelModalOpen(false);
      toast.success(editingLevel ? 'Niveau mis à jour.' : 'Niveau créé.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.'),
  });

  const saveSeriesMutation = useMutation({
    mutationFn: (vals: z.infer<typeof seriesFormSchema>) =>
      editingSeries
        ? apiFetch(`/classes/series/${editingSeries.id}`, {
            method: 'PATCH',
            body: JSON.stringify(vals),
          })
        : apiFetch('/classes/series', { method: 'POST', body: JSON.stringify(vals) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['series'] });
      setSeriesModalOpen(false);
      toast.success(editingSeries ? 'Série mise à jour.' : 'Série créée.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.'),
  });

  const saveRoomMutation = useMutation({
    mutationFn: (vals: z.infer<typeof classroomFormSchema>) =>
      editingRoom
        ? apiFetch(`/classes/classrooms/${editingRoom.id}`, {
            method: 'PATCH',
            body: JSON.stringify(vals),
          })
        : apiFetch('/classes/classrooms', { method: 'POST', body: JSON.stringify(vals) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classrooms'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      setRoomModalOpen(false);
      toast.success(editingRoom ? 'Salle mise à jour.' : 'Salle créée.');
    },
    onError: (err) =>
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.'),
  });

  const deleteClassMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force: boolean }) =>
      apiFetch<void>(`/classes/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      queryClient.invalidateQueries({ queryKey: ['academic-years'] });
      if (rosterTarget?.id === vars.id) setRosterTarget(null);
      setDeleteClassTarget(null);
      setForceDeleteClassWarning(null);
      setForceDeleteClassConfirm(false);
      toast.success('Classe supprimée définitivement.');
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setForceDeleteClassWarning(err.message);
        setForceDeleteClassConfirm(false);
        return;
      }
      setDeleteClassTarget(null);
      setForceDeleteClassWarning(null);
      setForceDeleteClassConfirm(false);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteLevelMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/classes/levels/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['levels'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      setDeleteLevelTarget(null);
      toast.success('Niveau supprimé.');
    },
    onError: (err) => {
      setDeleteLevelTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteSeriesMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/classes/series/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['series'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      setDeleteSeriesTarget(null);
      toast.success('Série supprimée.');
    },
    onError: (err) => {
      setDeleteSeriesTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteRoomMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/classes/classrooms/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classrooms'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      setDeleteRoomTarget(null);
      toast.success('Salle supprimée.');
    },
    onError: (err) => {
      setDeleteRoomTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const openCreateClass = () => {
    setEditingClass(null);
    const activeYear =
      yearsQuery.data?.items.find((y) => y.status === 'ACTIVE') ??
      yearsQuery.data?.items.find((y) => y.status !== 'CLOSED');
    const firstLevel = levelsQuery.data?.items[0];
    classForm.reset({
      name: '',
      academicYearId: activeYear?.id ?? 0,
      levelId: firstLevel?.id ?? 0,
      seriesId: null,
      classroomId: null,
      capacity: 35,
    });
    setClassModalOpen(true);
  };

  const openEditClass = (cls: ClassItem) => {
    setEditingClass(cls);
    classForm.reset({
      name: cls.name,
      academicYearId: cls.academicYearId,
      levelId: cls.levelId,
      seriesId: cls.seriesId,
      classroomId: cls.classroomId,
      capacity: cls.capacity,
    });
    setClassModalOpen(true);
  };

  const primaryAction = (() => {
    if (!canManage) return null;
    if (tab === 'classes') {
      return (
        <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateClass}>
          Nouvelle classe
        </Button>
      );
    }
    if (tab === 'levels') {
      return (
        <Button
          size="sm"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setEditingLevel(null);
            levelForm.reset({
              code: '',
              name: '',
              cycle: 'COLLEGE',
              orderIndex: (levelsQuery.data?.items.length ?? 0) + 1,
            });
            setLevelModalOpen(true);
          }}
        >
          Nouveau niveau
        </Button>
      );
    }
    if (tab === 'series') {
      return (
        <Button
          size="sm"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setEditingSeries(null);
            seriesForm.reset({ code: '', name: '', description: '' });
            setSeriesModalOpen(true);
          }}
        >
          Nouvelle série
        </Button>
      );
    }
    return (
      <Button
        size="sm"
        leftIcon={<Plus className="w-4 h-4" />}
        onClick={() => {
          setEditingRoom(null);
          roomForm.reset({
            code: '',
            name: '',
            building: 'Bâtiment principal',
            capacity: 35,
            roomType: 'CLASSROOM',
            isActive: true,
          });
          setRoomModalOpen(true);
        }}
      >
        Nouvelle salle
      </Button>
    );
  })();

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)] overflow-x-auto no-scrollbar max-w-full">
        {(
          [
            { id: 'classes', label: 'Classes' },
            { id: 'levels', label: 'Niveaux' },
            { id: 'series', label: 'Séries' },
            { id: 'classrooms', label: 'Salles' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[calc(var(--radius-md)-2px)] transition-colors whitespace-nowrap cursor-pointer ${
              tab === item.id
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {primaryAction}
    </div>
  );

  const classColumns: DataTableColumn<ClassItem>[] = [
    {
      key: 'name',
      header: 'Classe',
      sortValue: (cls) => cls.name,
      render: (cls) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--ui-text)]">{cls.name}</span>
          {cls.isArchived && <Badge variant="neutral">Archivée</Badge>}
        </div>
      ),
    },
    {
      key: 'year',
      header: 'Année',
      sortValue: (cls) => cls.academicYearName,
      render: (cls) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
          {cls.academicYearName}
        </span>
      ),
    },
    {
      key: 'level',
      header: 'Niveau & Série',
      sortValue: (cls) => cls.levelName,
      render: (cls) => (
        <span className="text-xs text-[var(--ui-text)]">
          {cls.levelName}
          {cls.seriesName ? ` · ${cls.seriesName}` : ''}
        </span>
      ),
    },
    {
      key: 'room',
      header: 'Salle attribuée',
      sortValue: (cls) => cls.classroomName ?? '',
      render: (cls) =>
        cls.classroomName ? (
          <span className="text-xs text-[var(--ui-text)]">
            {cls.classroomName}{' '}
            <span className="font-mono text-[var(--ui-text-secondary)]">
              ({cls.classroomCapacity} pl.)
            </span>
          </span>
        ) : (
          <span className="text-xs text-[var(--ui-text-secondary)]">Non attribuée</span>
        ),
    },
    {
      key: 'capacity',
      header: 'Effectif / Cap.',
      align: 'right',
      sortValue: (cls) => cls.enrolledCount,
      render: (cls) => (
        <Badge
          variant={cls.enrolledCount >= cls.capacity ? 'warning' : 'neutral'}
          className="font-mono tabular-nums"
        >
          {cls.enrolledCount} / {cls.capacity}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (cls) => (
        <div
          className="inline-flex items-center gap-1.5 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="xs"
            variant="outline"
            leftIcon={<Users className="w-3.5 h-3.5" />}
            onClick={() => setRosterTarget(cls)}
          >
            Élèves
          </Button>
          {canManage && cls.academicYearStatus !== 'CLOSED' && (
            <>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => openEditClass(cls)}
              >
                Modifier
              </Button>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Archive className="w-3.5 h-3.5" />}
                onClick={() => setArchiveTarget(cls)}
              >
                {cls.isArchived ? 'Restaurer' : 'Archiver'}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                aria-label={`Supprimer la classe ${cls.name}`}
                title="Supprimer la classe"
                onClick={() => {
                  setDeleteClassTarget(cls);
                  setForceDeleteClassWarning(
                    cls.enrolledCount > 0
                      ? `Cette classe compte ${cls.enrolledCount} élève(s) inscrit(s). La suppression effacera aussi les inscriptions, matières affectées, évaluations et bulletins liés.`
                      : null
                  );
                  setForceDeleteClassConfirm(false);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const levelColumns: DataTableColumn<LevelItem>[] = [
    {
      key: 'order',
      header: 'Ordre',
      sortValue: (l) => l.orderIndex,
      render: (l) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
          #{l.orderIndex}
        </span>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      sortValue: (l) => l.code,
      render: (l) => (
        <Badge variant="primary" className="font-mono">
          {l.code}
        </Badge>
      ),
    },
    {
      key: 'name',
      header: 'Libellé',
      sortValue: (l) => l.name,
      render: (l) => <span className="font-medium text-[var(--ui-text)]">{l.name}</span>,
    },
    {
      key: 'cycle',
      header: 'Cycle',
      sortValue: (l) => l.cycle,
      render: (l) => (
        <Badge variant="neutral">{l.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'}</Badge>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (lvl: LevelItem) => (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setEditingLevel(lvl);
                    levelForm.reset(lvl);
                    setLevelModalOpen(true);
                  }}
                >
                  Modifier
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  aria-label={`Supprimer le niveau ${lvl.name}`}
                  onClick={() => setDeleteLevelTarget(lvl)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const seriesColumns: DataTableColumn<SeriesItem>[] = [
    {
      key: 'code',
      header: 'Code',
      sortValue: (s) => s.code,
      render: (s) => (
        <Badge variant="primary" className="font-mono">
          {s.code}
        </Badge>
      ),
    },
    {
      key: 'name',
      header: 'Intitulé',
      sortValue: (s) => s.name,
      render: (s) => <span className="font-medium text-[var(--ui-text)]">{s.name}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      render: (s) => (
        <span className="text-xs text-[var(--ui-text-secondary)]">{s.description || '—'}</span>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (s: SeriesItem) => (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setEditingSeries(s);
                    seriesForm.reset(s);
                    setSeriesModalOpen(true);
                  }}
                >
                  Modifier
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  aria-label={`Supprimer la série ${s.name}`}
                  onClick={() => setDeleteSeriesTarget(s)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const classroomColumns: DataTableColumn<ClassroomItem>[] = [
    {
      key: 'code',
      header: 'Code',
      sortValue: (r) => r.code,
      render: (r) => (
        <Badge variant="neutral" className="font-mono">
          {r.code}
        </Badge>
      ),
    },
    {
      key: 'name',
      header: 'Salle',
      sortValue: (r) => r.name,
      render: (r) => <span className="font-medium text-[var(--ui-text)]">{r.name}</span>,
    },
    {
      key: 'building',
      header: 'Bâtiment & Type',
      sortValue: (r) => r.building,
      render: (r) => (
        <span className="text-xs text-[var(--ui-text-secondary)]">
          {r.building} · {ROOM_TYPE_LABELS[r.roomType]}
        </span>
      ),
    },
    {
      key: 'capacity',
      header: 'Capacité',
      align: 'right',
      sortValue: (r) => r.capacity,
      render: (r) => (
        <span className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
          {r.capacity} places
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      sortValue: (r) => (r.isActive ? 1 : 0),
      render: (r) => <StatusIndicator active={r.isActive} />,
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (room: ClassroomItem) => (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setEditingRoom(room);
                    roomForm.reset(room);
                    setRoomModalOpen(true);
                  }}
                >
                  Modifier
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  aria-label={`Supprimer la salle ${room.name}`}
                  onClick={() => setDeleteRoomTarget(room)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <AppLayout
      title="Niveaux, Séries, Salles & Classes"
      subtitle="Structurez les divisions pédagogiques, attribuez les salles et contrôlez les capacités d’accueil."
      actions={headerActions}
    >
      <div className="space-y-5">
        {tab === 'classes' && (
          <>
            <Card>
              <CardContent className="p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                <div className="flex-1 min-w-0">
                  <Input
                    type="search"
                    controlSize="sm"
                    leftIcon={<Search className="w-4 h-4" />}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Rechercher une classe (ex: 6e A, Terminale S)..."
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <Select
                    controlSize="sm"
                    aria-label="Filtrer par année scolaire"
                    value={yearFilter}
                    onChange={(e) => {
                      setYearFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-auto min-w-[160px]"
                  >
                    <option value="">Toutes les années</option>
                    {yearsQuery.data?.items.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                  </Select>

                  <Select
                    controlSize="sm"
                    aria-label="Filtrer par niveau"
                    value={levelFilter}
                    onChange={(e) => {
                      setLevelFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-auto min-w-[160px]"
                  >
                    <option value="">Tous les niveaux</option>
                    {levelsQuery.data?.items.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>

                  <label className="inline-flex items-center gap-2 px-2 py-1.5 text-xs text-[var(--ui-text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeArchived}
                      onChange={(e) => {
                        setIncludeArchived(e.target.checked);
                        setPage(1);
                      }}
                      className="rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
                    />
                    <span>Inclure archivées</span>
                  </label>
                </div>
              </CardContent>
            </Card>

            {classesQuery.isError ? (
              <ErrorBanner
                message="Impossible de charger les classes."
                onRetry={() => classesQuery.refetch()}
              />
            ) : (
              <DataTable
                rows={classesQuery.data?.items ?? []}
                columns={classColumns}
                getRowKey={(cls) => cls.id}
                isLoading={classesQuery.isLoading}
                skeletonRows={6}
                onRowClick={(cls) => setRosterTarget(cls)}
                emptyTitle="Aucune classe trouvée"
                emptyDescription="Créez d’abord une année scolaire et les niveaux, puis ajoutez vos classes."
                emptyAction={
                  canManage ? (
                    <Button size="sm" onClick={openCreateClass}>
                      Créer une classe
                    </Button>
                  ) : undefined
                }
                pagination={
                  classesQuery.data
                    ? {
                        page: classesQuery.data.pagination.page,
                        totalPages: classesQuery.data.pagination.totalPages,
                        total: classesQuery.data.pagination.total,
                        limit: classesQuery.data.pagination.limit,
                        itemLabel: 'classes',
                        onPageChange: setPage,
                      }
                    : undefined
                }
                renderMobileCard={(cls) => (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-[var(--ui-text)]">{cls.name}</p>
                          {cls.isArchived && <Badge variant="neutral">Archivée</Badge>}
                        </div>
                        <p className="text-xs text-[var(--ui-text-secondary)]">
                          {cls.levelName}
                          {cls.seriesName ? ` · ${cls.seriesName}` : ''} ·{' '}
                          <span className="font-mono">{cls.academicYearName}</span>
                        </p>
                      </div>
                      <Badge variant="neutral" className="font-mono tabular-nums shrink-0">
                        {cls.enrolledCount}/{cls.capacity} pl.
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--ui-text-secondary)]">
                      Salle :{' '}
                      {cls.classroomName
                        ? `${cls.classroomName} (${cls.classroomCapacity} pl.)`
                        : 'Non attribuée'}
                    </p>
                    <div
                      className="flex flex-wrap items-center gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        leftIcon={<Users className="w-3.5 h-3.5" />}
                        onClick={() => setRosterTarget(cls)}
                      >
                        Élèves
                      </Button>
                      {canManage && cls.academicYearStatus !== 'CLOSED' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                            onClick={() => openEditClass(cls)}
                          >
                            Modifier
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={cls.isArchived ? 'Restaurer' : 'Archiver'}
                            onClick={() => setArchiveTarget(cls)}
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 dark:text-red-400"
                            aria-label={`Supprimer la classe ${cls.name}`}
                            onClick={() => {
                              setDeleteClassTarget(cls);
                              setForceDeleteClassWarning(
                                cls.enrolledCount > 0
                                  ? `Cette classe compte ${cls.enrolledCount} élève(s) inscrit(s). La suppression effacera aussi les inscriptions, matières affectées, évaluations et bulletins liés.`
                                  : null
                              );
                              setForceDeleteClassConfirm(false);
                            }}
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
          </>
        )}

        {tab === 'levels' && (
          <div className="space-y-4">
            {canManage && (
              <Card>
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    Vous pouvez initialiser automatiquement les 7 niveaux standards (6e, 5e, 4e, 3e, Seconde, Première, Terminale).
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={seedLevelsMutation.isPending}
                    leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                    onClick={() => seedLevelsMutation.mutate()}
                  >
                    Initialiser 6e à Terminale
                  </Button>
                </CardContent>
              </Card>
            )}

            <DataTable
              rows={levelsQuery.data?.items ?? []}
              columns={levelColumns}
              getRowKey={(lvl) => lvl.id}
              isLoading={levelsQuery.isLoading}
              skeletonRows={5}
              emptyTitle="Aucun niveau configuré"
              emptyDescription="Initialisez les niveaux du collège et du lycée en un clic ou créez-les manuellement."
              renderMobileCard={(lvl) => (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--ui-text)]">
                      {lvl.name}{' '}
                      <span className="font-mono text-xs text-[var(--ui-text-secondary)]">
                        ({lvl.code})
                      </span>
                    </p>
                    <p className="text-xs text-[var(--ui-text-secondary)]">
                      Ordre #{lvl.orderIndex} · {lvl.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setEditingLevel(lvl);
                          levelForm.reset(lvl);
                          setLevelModalOpen(true);
                        }}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-red-600 dark:text-red-400"
                        aria-label={`Supprimer le niveau ${lvl.name}`}
                        onClick={() => setDeleteLevelTarget(lvl)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            />
          </div>
        )}

        {tab === 'series' && (
          <div className="space-y-4">
            {canManage && (
              <Card>
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    Les séries permettent de spécialiser les classes du lycée (Générale, L, ES, S, ou filières personnalisées).
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={seedSeriesMutation.isPending}
                    leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                    onClick={() => seedSeriesMutation.mutate()}
                  >
                    Initialiser séries standards
                  </Button>
                </CardContent>
              </Card>
            )}

            <DataTable
              rows={seriesQuery.data?.items ?? []}
              columns={seriesColumns}
              getRowKey={(s) => s.id}
              isLoading={seriesQuery.isLoading}
              skeletonRows={4}
              emptyTitle="Aucune série enregistrée"
              emptyDescription="Ajoutez vos séries d’enseignement ou initialisez les séries standards."
              renderMobileCard={(s) => (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--ui-text)]">
                      {s.name}{' '}
                      <span className="font-mono text-xs text-[var(--ui-text-secondary)]">
                        ({s.code})
                      </span>
                    </p>
                    {s.description && (
                      <p className="text-xs text-[var(--ui-text-secondary)] truncate">
                        {s.description}
                      </p>
                    )}
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setEditingSeries(s);
                          seriesForm.reset(s);
                          setSeriesModalOpen(true);
                        }}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-red-600 dark:text-red-400"
                        aria-label={`Supprimer la série ${s.name}`}
                        onClick={() => setDeleteSeriesTarget(s)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            />
          </div>
        )}

        {tab === 'classrooms' && (
          <DataTable
            rows={classroomsQuery.data?.items ?? []}
            columns={classroomColumns}
            getRowKey={(r) => r.id}
            isLoading={classroomsQuery.isLoading}
            skeletonRows={5}
            emptyTitle="Aucune salle enregistrée"
            emptyDescription="Enregistrez les salles de cours, laboratoires et salles informatiques avec leur capacité maximale."
            renderMobileCard={(room) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--ui-text)]">
                      {room.name}{' '}
                      <span className="font-mono text-xs text-[var(--ui-text-secondary)]">
                        ({room.code})
                      </span>
                    </p>
                    <p className="text-xs text-[var(--ui-text-secondary)]">
                      {room.building} · {ROOM_TYPE_LABELS[room.roomType]} ·{' '}
                      <span className="font-mono tabular-nums">{room.capacity} places</span>
                    </p>
                  </div>
                  <StatusIndicator active={room.isActive} />
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setEditingRoom(room);
                        roomForm.reset(room);
                        setRoomModalOpen(true);
                      }}
                    >
                      Modifier
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 dark:text-red-400"
                      aria-label={`Supprimer la salle ${room.name}`}
                      onClick={() => setDeleteRoomTarget(room)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          />
        )}
      </div>

      {/* Modal Classe */}
      <Modal
        open={classModalOpen}
        onClose={() => setClassModalOpen(false)}
        title={editingClass ? `Modifier ${editingClass.name}` : 'Créer une classe'}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setClassModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="class-form" loading={saveClassMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="class-form"
          onSubmit={classForm.handleSubmit((vals) => saveClassMutation.mutate(vals))}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label="Nom de la classe"
              htmlFor="cls-name"
              required
              error={classForm.formState.errors.name?.message}
            >
              <Input
                id="cls-name"
                placeholder="ex: 6e A"
                hasError={Boolean(classForm.formState.errors.name)}
                {...classForm.register('name')}
              />
            </FormField>

            <FormField label="Année scolaire" htmlFor="cls-year" required>
              <Select
                id="cls-year"
                disabled={Boolean(editingClass)}
                {...classForm.register('academicYearId', { valueAsNumber: true })}
              >
                <option value={0}>Sélectionner...</option>
                {yearsQuery.data?.items
                  .filter((y) => y.status !== 'CLOSED')
                  .map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
              </Select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Niveau" htmlFor="cls-level" required>
              <Select id="cls-level" {...classForm.register('levelId', { valueAsNumber: true })}>
                <option value={0}>Sélectionner...</option>
                {levelsQuery.data?.items.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Série (optionnel)" htmlFor="cls-series">
              <Select
                id="cls-series"
                {...classForm.register('seriesId', {
                  setValueAs: (v) => (v ? Number(v) : null),
                })}
              >
                <option value="">Aucune</option>
                {seriesQuery.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Salle attribuée (optionnel)" htmlFor="cls-room">
              <Select
                id="cls-room"
                {...classForm.register('classroomId', {
                  setValueAs: (v) => (v ? Number(v) : null),
                })}
              >
                <option value="">Aucune salle</option>
                {classroomsQuery.data?.items
                  .filter((r) => r.isActive)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.capacity} pl.)
                    </option>
                  ))}
              </Select>
            </FormField>

            <FormField label="Capacité maximale (élèves)" htmlFor="cls-cap" required>
              <Input
                id="cls-cap"
                type="number"
                className="font-mono"
                {...classForm.register('capacity', { valueAsNumber: true })}
              />
            </FormField>
          </div>
        </form>
      </Modal>

      {/* Modal Niveau */}
      <Modal
        open={levelModalOpen}
        onClose={() => setLevelModalOpen(false)}
        title={editingLevel ? 'Modifier le niveau' : 'Nouveau niveau'}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setLevelModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="level-form" loading={saveLevelMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="level-form"
          onSubmit={levelForm.handleSubmit((vals) => saveLevelMutation.mutate(vals))}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Code" htmlFor="lvl-code" required>
              <Input
                id="lvl-code"
                placeholder="ex: 6E"
                className="font-mono uppercase"
                {...levelForm.register('code')}
              />
            </FormField>
            <FormField label="Ordre" htmlFor="lvl-order" required>
              <Input
                id="lvl-order"
                type="number"
                className="font-mono"
                {...levelForm.register('orderIndex', { valueAsNumber: true })}
              />
            </FormField>
          </div>
          <FormField label="Libellé" htmlFor="lvl-name" required>
            <Input
              id="lvl-name"
              placeholder="ex: Sixième (6e)"
              {...levelForm.register('name')}
            />
          </FormField>
          <FormField label="Cycle" htmlFor="lvl-cycle" required>
            <Select id="lvl-cycle" {...levelForm.register('cycle')}>
              <option value="COLLEGE">Collège</option>
              <option value="LYCEE">Lycée</option>
            </Select>
          </FormField>
        </form>
      </Modal>

      {/* Modal Série */}
      <Modal
        open={seriesModalOpen}
        onClose={() => setSeriesModalOpen(false)}
        title={editingSeries ? 'Modifier la série' : 'Nouvelle série'}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setSeriesModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="series-form" loading={saveSeriesMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="series-form"
          onSubmit={seriesForm.handleSubmit((vals) => saveSeriesMutation.mutate(vals))}
          className="space-y-4"
        >
          <FormField label="Code" htmlFor="ser-code" required>
            <Input
              id="ser-code"
              placeholder="ex: S"
              className="font-mono uppercase"
              {...seriesForm.register('code')}
            />
          </FormField>
          <FormField label="Nom" htmlFor="ser-name" required>
            <Input
              id="ser-name"
              placeholder="ex: Scientifique (S)"
              {...seriesForm.register('name')}
            />
          </FormField>
          <FormField label="Description" htmlFor="ser-desc">
            <Input id="ser-desc" {...seriesForm.register('description')} />
          </FormField>
        </form>
      </Modal>

      {/* Modal Salle */}
      <Modal
        open={roomModalOpen}
        onClose={() => setRoomModalOpen(false)}
        title={editingRoom ? 'Modifier la salle' : 'Nouvelle salle'}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setRoomModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="room-form" loading={saveRoomMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="room-form"
          onSubmit={roomForm.handleSubmit((vals) => saveRoomMutation.mutate(vals))}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Code" htmlFor="rm-code" required>
              <Input
                id="rm-code"
                placeholder="ex: S-101"
                className="font-mono uppercase"
                {...roomForm.register('code')}
              />
            </FormField>
            <FormField label="Capacité" htmlFor="rm-cap" required>
              <Input
                id="rm-cap"
                type="number"
                className="font-mono"
                {...roomForm.register('capacity', { valueAsNumber: true })}
              />
            </FormField>
          </div>
          <FormField label="Nom" htmlFor="rm-name" required>
            <Input id="rm-name" placeholder="ex: Salle 101" {...roomForm.register('name')} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Bâtiment" htmlFor="rm-bld" required>
              <Input id="rm-bld" {...roomForm.register('building')} />
            </FormField>
            <FormField label="Type" htmlFor="rm-type" required>
              <Select id="rm-type" {...roomForm.register('roomType')}>
                <option value="CLASSROOM">Salle de cours</option>
                <option value="LAB">Laboratoire</option>
                <option value="IT_ROOM">Salle informatique</option>
                <option value="EXAM_HALL">Salle d’examen</option>
              </Select>
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--ui-text)] cursor-pointer">
            <input
              type="checkbox"
              {...roomForm.register('isActive')}
              className="rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
            />
            <span>Salle disponible pour affectation</span>
          </label>
        </form>
      </Modal>

      {/* Modal Liste des élèves de la classe */}
      <Modal
        open={Boolean(rosterTarget)}
        onClose={() => setRosterTarget(null)}
        title={rosterTarget ? `Liste des élèves · ${rosterTarget.name}` : ''}
        subtitle={
          rosterTarget
            ? `${rosterTarget.academicYearName} · ${rosterTarget.levelName} · ${rosterTarget.enrolledCount} / ${rosterTarget.capacity} places occupées`
            : undefined
        }
        size="xl"
      >
        {rosterQuery.isLoading ? (
          <TableSkeleton rows={4} cols={4} />
        ) : rosterQuery.data && rosterQuery.data.students.length > 0 ? (
          <div className="border border-[var(--ui-border)] rounded-[var(--radius-md)] overflow-hidden">
            <ul className="sm:hidden divide-y divide-[var(--ui-border-subtle)]">
              {rosterQuery.data.students.map((st) => (
                <li
                  key={st.enrollmentId}
                  className="p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar firstName={st.firstName} lastName={st.lastName} size="xs" />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ui-text)] truncate">
                        {st.lastName} {st.firstName}
                      </p>
                      <p className="font-mono text-[var(--ui-text-secondary)] tabular-nums">
                        {st.matricule} · {st.dateOfBirth}
                      </p>
                    </div>
                  </div>
                  <Badge variant="success">
                    {st.status === 'ACTIVE' ? 'Inscrit' : st.status}
                  </Badge>
                </li>
              ))}
            </ul>

            <table className="hidden sm:table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)] text-xs font-semibold text-[var(--ui-text-secondary)]">
                  <th className="py-2.5 px-3">Matricule</th>
                  <th className="py-2.5 px-3">Élève</th>
                  <th className="py-2.5 px-3">Genre</th>
                  <th className="py-2.5 px-3">Né(e) le</th>
                  <th className="py-2.5 px-3 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ui-border-subtle)] text-sm">
                {rosterQuery.data.students.map((st) => (
                  <tr
                    key={st.enrollmentId}
                    className="hover:bg-[var(--ui-surface-subtle)]/60 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono text-xs font-medium text-[var(--ui-text-secondary)]">
                      {st.matricule}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[var(--ui-text)]">
                      {st.lastName} {st.firstName}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[var(--ui-text-secondary)]">
                      {st.gender === 'F' ? 'Féminin' : 'Masculin'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
                      {st.dateOfBirth}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Badge variant="success">
                        {st.status === 'ACTIVE' ? 'Inscrit' : st.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-8 text-center border border-dashed border-[var(--ui-border)] rounded-[var(--radius-md)]">
            <p className="text-sm font-medium text-[var(--ui-text)]">
              Aucun élève inscrit dans cette classe
            </p>
            <p className="mt-1 text-xs text-[var(--ui-text-secondary)] max-w-sm mx-auto">
              Inscrivez des élèves depuis le module Élèves pour constituer l’effectif de cette division.
            </p>
            <Link
              to="/students"
              onClick={() => setRosterTarget(null)}
              className="mt-4 inline-flex items-center px-3 py-1.5 text-xs font-medium text-[var(--ui-accent)] bg-[var(--ui-accent-soft)] rounded-[var(--radius-md)] hover:opacity-90"
            >
              Accéder aux élèves
            </Link>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(archiveTarget)}
        title={
          archiveTarget?.isArchived
            ? `Restaurer la classe ${archiveTarget.name} ?`
            : `Archiver la classe ${archiveTarget?.name} ?`
        }
        description={
          archiveTarget?.isArchived
            ? 'La classe redeviendra visible dans les listes actives.'
            : 'La classe sera masquée des listes actives tout en conservant son historique.'
        }
        confirmLabel={archiveTarget?.isArchived ? 'Restaurer' : 'Archiver'}
        danger={!archiveTarget?.isArchived}
        isPending={archiveClassMutation.isPending}
        onConfirm={() => archiveTarget && archiveClassMutation.mutate(archiveTarget)}
        onCancel={() => setArchiveTarget(null)}
      />

      <Modal
        open={Boolean(deleteClassTarget)}
        onClose={() => {
          if (deleteClassMutation.isPending) return;
          setDeleteClassTarget(null);
          setForceDeleteClassWarning(null);
          setForceDeleteClassConfirm(false);
        }}
        title={
          deleteClassTarget ? `Supprimer la classe « ${deleteClassTarget.name} » ?` : 'Supprimer ?'
        }
        subtitle={
          deleteClassTarget
            ? `Cette action est irréversible pour l’exercice ${deleteClassTarget.academicYearName}.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={deleteClassMutation.isPending}
              onClick={() => {
                setDeleteClassTarget(null);
                setForceDeleteClassWarning(null);
                setForceDeleteClassConfirm(false);
              }}
            >
              Annuler
            </Button>
            <Button
              variant="danger"
              loading={deleteClassMutation.isPending}
              disabled={Boolean(forceDeleteClassWarning) && !forceDeleteClassConfirm}
              onClick={() =>
                deleteClassTarget &&
                deleteClassMutation.mutate({
                  id: deleteClassTarget.id,
                  force: Boolean(forceDeleteClassWarning),
                })
              }
            >
              Supprimer définitivement
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-[var(--radius-md)] bg-red-500/10 text-red-600 dark:text-red-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <p className="text-xs text-[var(--ui-text-secondary)] leading-relaxed">
              Vérifiez qu’aucune donnée active ne dépend de cette classe avant de confirmer la suppression.
            </p>
          </div>

          {forceDeleteClassWarning && (
            <div className="space-y-3">
              <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-[var(--radius-md)] text-xs text-red-700 dark:text-red-300 leading-relaxed">
                {forceDeleteClassWarning}
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceDeleteClassConfirm}
                  onChange={(e) => setForceDeleteClassConfirm(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--ui-border)] accent-red-600"
                />
                <span>
                  Confirmer la suppression définitive des inscriptions, matières, notes et bulletins associés.
                </span>
              </label>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteLevelTarget)}
        title={
          deleteLevelTarget
            ? `Supprimer le niveau « ${deleteLevelTarget.name} » ?`
            : 'Supprimer le niveau ?'
        }
        description="Ce niveau sera supprimé s’il n’est rattaché à aucune classe existante."
        confirmLabel="Supprimer"
        danger
        isPending={deleteLevelMutation.isPending}
        onConfirm={() => deleteLevelTarget && deleteLevelMutation.mutate(deleteLevelTarget.id)}
        onCancel={() => setDeleteLevelTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteSeriesTarget)}
        title={
          deleteSeriesTarget
            ? `Supprimer la série « ${deleteSeriesTarget.name} » ?`
            : 'Supprimer la série ?'
        }
        description="La série sera supprimée définitivement. Les classes éventuellement rattachées resteront actives sans série attribuée."
        confirmLabel="Supprimer"
        danger
        isPending={deleteSeriesMutation.isPending}
        onConfirm={() => deleteSeriesTarget && deleteSeriesMutation.mutate(deleteSeriesTarget.id)}
        onCancel={() => setDeleteSeriesTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteRoomTarget)}
        title={
          deleteRoomTarget
            ? `Supprimer la salle « ${deleteRoomTarget.name} » ?`
            : 'Supprimer la salle ?'
        }
        description="La salle sera retirée du référentiel. Les classes et créneaux d’emploi du temps qui l’utilisaient resteront actifs sans salle attribuée."
        confirmLabel="Supprimer"
        danger
        isPending={deleteRoomMutation.isPending}
        onConfirm={() => deleteRoomTarget && deleteRoomMutation.mutate(deleteRoomTarget.id)}
        onCancel={() => setDeleteRoomTarget(null)}
      />
    </AppLayout>
  );
}
