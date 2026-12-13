import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  Copy,
  Edit3,
  Plus,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmModal,
  DataTable,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Modal,
  Select,
  StatusIndicator,
  Textarea,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  ClassCurriculumResponse,
  ClassItem,
  ClassSubjectItem,
  PaginatedResponse,
  SubjectItem,
  TeacherItem,
} from '../../types/api.ts';

const DEPARTMENTS = [
  'Sciences',
  'Lettres & Langues',
  'Sciences Humaines',
  'Arts & Sport',
  'Technologie',
  'Général',
] as const;

const parseDecimalInput = (raw: string): number => {
  const num = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(num) ? num : Number.NaN;
};

const subjectFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Minimum 2 caractères.')
    .max(16, 'Maximum 16 caractères.')
    .regex(/^[A-Za-z0-9_-]+$/, 'Lettres, chiffres, tirets ou underscores uniquement.'),
  name: z
    .string()
    .trim()
    .min(2, 'Minimum 2 caractères.')
    .max(100, 'Maximum 100 caractères.'),
  department: z.string().trim().min(2, 'Pôle disciplinaire requis.'),
  defaultCoefficient: z.string().refine((v) => {
    const n = parseDecimalInput(v);
    return !Number.isNaN(n) && n >= 0.5 && n <= 20;
  }, 'Coefficient entre 0.5 et 20.'),
  description: z.string().max(500, '500 caractères maximum.'),
  isActive: z.boolean(),
});

type SubjectFormValues = z.infer<typeof subjectFormSchema>;

const assignFormSchema = z.object({
  subjectId: z.string().min(1, 'Sélectionnez une matière.'),
  teacherId: z.string(),
  coefficient: z.string().refine((v) => {
    const n = parseDecimalInput(v);
    return !Number.isNaN(n) && n >= 0.5 && n <= 20;
  }, 'Coefficient entre 0.5 et 20.'),
  weeklyHours: z.string().refine((v) => {
    const n = parseDecimalInput(v);
    return !Number.isNaN(n) && n >= 0.5 && n <= 40;
  }, 'Volume entre 0.5h et 40h.'),
  isOptional: z.boolean(),
});

type AssignFormValues = z.infer<typeof assignFormSchema>;

export function SubjectsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canWrite = hasPermission('subjects:write');
  const canReadClasses = hasPermission('classes:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadYears = hasPermission('academic_years:read');

  const [activeTab, setActiveTab] = useState<'curriculum' | 'catalog'>(
    canReadClasses ? 'curriculum' : 'catalog'
  );

  // Catalog filters
  const [catalogSearch, setCatalogSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  // Curriculum selectors
  const [selectedYearId, setSelectedYearId] = useState<number>(0);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);

  // Modals state
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [editingClassSubject, setEditingClassSubject] = useState<ClassSubjectItem | null>(null);

  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceClassId, setCopySourceClassId] = useState<number>(0);
  const [copyIncludeTeachers, setCopyIncludeTeachers] = useState(true);

  const [removeTarget, setRemoveTarget] = useState<ClassSubjectItem | null>(null);
  const [deleteSubjectTarget, setDeleteSubjectTarget] = useState<SubjectItem | null>(null);
  const [forceDeleteSubjectWarning, setForceDeleteSubjectWarning] = useState<string | null>(null);
  const [forceDeleteSubjectConfirm, setForceDeleteSubjectConfirm] = useState(false);

  // Queries
  const catalogParams = new URLSearchParams();
  if (catalogSearch.trim()) catalogParams.set('search', catalogSearch.trim());
  if (departmentFilter) catalogParams.set('department', departmentFilter);

  const subjectsQuery = useQuery({
    queryKey: ['subjects', catalogSearch.trim(), departmentFilter],
    queryFn: () =>
      apiFetch<{ items: SubjectItem[] }>(
        `/subjects${catalogParams.toString() ? `?${catalogParams.toString()}` : ''}`
      ),
  });

  const activeSubjectsQuery = useQuery({
    queryKey: ['subjects-active-options'],
    queryFn: () => apiFetch<{ items: SubjectItem[] }>('/subjects?activeOnly=true'),
    enabled: canWrite,
  });

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const classesQuery = useQuery({
    queryKey: ['classes', 'subjects-module'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
  });

  const teachersQuery = useQuery({
    queryKey: ['teachers-active-options'],
    queryFn: () =>
      apiFetch<PaginatedResponse<TeacherItem>>('/teachers?isActive=true&page=1&limit=100'),
    enabled: canReadTeachers && canWrite,
  });

  const years = yearsQuery.data?.items ?? [];
  const allClasses = (classesQuery.data?.items ?? []).filter((c) => !c.isArchived);

  // Default year to active year
  useEffect(() => {
    if (selectedYearId === 0 && years.length > 0) {
      const active = years.find((y) => y.status === 'ACTIVE') ?? years[0];
      setSelectedYearId(active.id);
    }
  }, [years, selectedYearId]);

  const filteredClasses =
    selectedYearId > 0
      ? allClasses.filter((c) => c.academicYearId === selectedYearId)
      : allClasses;

  // Keep selectedClassId aligned with filteredClasses
  useEffect(() => {
    if (filteredClasses.length === 0) {
      if (selectedClassId !== 0) setSelectedClassId(0);
      return;
    }
    if (!filteredClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(filteredClasses[0].id);
    }
  }, [filteredClasses, selectedClassId]);

  const curriculumQuery = useQuery({
    queryKey: ['class-curriculum', selectedClassId],
    queryFn: () => apiFetch<ClassCurriculumResponse>(`/subjects/classes/${selectedClassId}`),
    enabled: canReadClasses && selectedClassId > 0,
  });

  // Catalog Subject Form
  const subjectForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: {
      code: '',
      name: '',
      department: 'Sciences',
      defaultCoefficient: '2',
      description: '',
      isActive: true,
    },
  });

  useEffect(() => {
    if (!subjectModalOpen) return;
    if (editingSubject) {
      subjectForm.reset({
        code: editingSubject.code,
        name: editingSubject.name,
        department: editingSubject.department,
        defaultCoefficient: String(editingSubject.defaultCoefficient),
        description: editingSubject.description,
        isActive: editingSubject.isActive,
      });
    } else {
      subjectForm.reset({
        code: '',
        name: '',
        department: 'Sciences',
        defaultCoefficient: '2',
        description: '',
        isActive: true,
      });
    }
  }, [subjectModalOpen, editingSubject, subjectForm]);

  const saveSubjectMutation = useMutation({
    mutationFn: (values: SubjectFormValues) => {
      const defaultCoefficient = parseDecimalInput(values.defaultCoefficient);
      if (editingSubject) {
        return apiFetch<SubjectItem>(`/subjects/${editingSubject.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            code: values.code.trim().toUpperCase(),
            name: values.name.trim(),
            department: values.department.trim(),
            defaultCoefficient,
            description: values.description.trim(),
            isActive: values.isActive,
          }),
        });
      }
      return apiFetch<SubjectItem>('/subjects', {
        method: 'POST',
        body: JSON.stringify({
          code: values.code.trim().toUpperCase(),
          name: values.name.trim(),
          department: values.department.trim(),
          defaultCoefficient,
          description: values.description.trim(),
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['subjects-active-options'] });
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      setSubjectModalOpen(false);
      setEditingSubject(null);
      toast.success(
        editingSubject ? 'Matière mise à jour.' : 'Matière ajoutée au référentiel.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de l’enregistrement.');
    },
  });

  // Class Subject Assignment Form
  const assignForm = useForm<AssignFormValues>({
    resolver: zodResolver(assignFormSchema),
    defaultValues: {
      subjectId: '',
      teacherId: '',
      coefficient: '2',
      weeklyHours: '3',
      isOptional: false,
    },
  });

  const assignedSubjectIds = new Set(
    (curriculumQuery.data?.items ?? []).map((item) => item.subjectId)
  );
  const availableSubjects = (activeSubjectsQuery.data?.items ?? []).filter(
    (s) => !assignedSubjectIds.has(s.id)
  );

  useEffect(() => {
    if (!assignModalOpen) return;
    if (editingClassSubject) {
      assignForm.reset({
        subjectId: String(editingClassSubject.subjectId),
        teacherId: editingClassSubject.teacherId ? String(editingClassSubject.teacherId) : '',
        coefficient: String(editingClassSubject.coefficient),
        weeklyHours: String(editingClassSubject.weeklyHours),
        isOptional: editingClassSubject.isOptional,
      });
    } else {
      const firstSub = availableSubjects[0];
      assignForm.reset({
        subjectId: firstSub ? String(firstSub.id) : '',
        teacherId: '',
        coefficient: firstSub ? String(firstSub.defaultCoefficient) : '2',
        weeklyHours: '3',
        isOptional: false,
      });
    }
  }, [assignModalOpen, editingClassSubject, assignForm]);

  const saveAssignmentMutation = useMutation({
    mutationFn: (values: AssignFormValues) => {
      const coefficient = parseDecimalInput(values.coefficient);
      const weeklyHours = parseDecimalInput(values.weeklyHours);
      const teacherId = values.teacherId ? Number(values.teacherId) : null;

      if (editingClassSubject) {
        return apiFetch<ClassSubjectItem>(
          `/subjects/class-subjects/${editingClassSubject.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              teacherId,
              coefficient,
              weeklyHours,
              isOptional: values.isOptional,
            }),
          }
        );
      }

      return apiFetch<ClassSubjectItem>(`/subjects/classes/${selectedClassId}`, {
        method: 'POST',
        body: JSON.stringify({
          subjectId: Number(values.subjectId),
          teacherId,
          coefficient,
          weeklyHours,
          isOptional: values.isOptional,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['class-curriculum', selectedClassId] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      setAssignModalOpen(false);
      setEditingClassSubject(null);
      toast.success(
        editingClassSubject
          ? 'Affectation mise à jour.'
          : 'Matière ajoutée au programme de la classe.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Opération refusée.');
    },
  });

  const removeMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/subjects/class-subjects/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['class-curriculum', selectedClassId] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      setRemoveTarget(null);
      toast.success('Matière retirée du programme.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteSubjectMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force: boolean }) =>
      apiFetch<void>(`/subjects/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['subjects-active-options'] });
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      setDeleteSubjectTarget(null);
      setForceDeleteSubjectWarning(null);
      setForceDeleteSubjectConfirm(false);
      toast.success('Matière supprimée du référentiel.');
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setForceDeleteSubjectWarning(err.message);
        setForceDeleteSubjectConfirm(false);
        return;
      }
      setDeleteSubjectTarget(null);
      setForceDeleteSubjectWarning(null);
      setForceDeleteSubjectConfirm(false);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const copyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ copiedCount: number; sourceClassName: string; targetClassName: string }>(
        `/subjects/classes/${selectedClassId}/copy-from`,
        {
          method: 'POST',
          body: JSON.stringify({
            sourceClassId: copySourceClassId,
            includeTeachers: copyIncludeTeachers,
          }),
        }
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['class-curriculum', selectedClassId] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      setCopyModalOpen(false);
      toast.success(
        `${res.copiedCount} matière(s) copiée(s) depuis ${res.sourceClassName} vers ${res.targetClassName}.`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la copie.');
    },
  });

  const curriculum = curriculumQuery.data;
  const isClosedYear = curriculum?.classInfo.academicYearStatus === 'CLOSED';
  const copyCandidates = allClasses.filter((c) => c.id !== selectedClassId);

  const curriculumColumns: DataTableColumn<ClassSubjectItem>[] = [
    {
      key: 'subject',
      header: 'Matière',
      sortValue: (i) => i.subjectName,
      render: (item) => (
        <div className="flex items-center gap-2.5">
          <Badge variant="primary" className="font-mono">
            {item.subjectCode}
          </Badge>
          <span className="font-medium text-[var(--ui-text)]">{item.subjectName}</span>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Pôle',
      sortValue: (i) => i.subjectDepartment,
      render: (item) => (
        <span className="text-xs text-[var(--ui-text-secondary)]">
          {item.subjectDepartment}
        </span>
      ),
    },
    {
      key: 'coefficient',
      header: 'Coefficient',
      sortValue: (i) => i.coefficient,
      render: (item) => (
        <span className="font-mono font-semibold text-[var(--ui-text)] tabular-nums">
          {item.coefficient}
        </span>
      ),
    },
    {
      key: 'weeklyHours',
      header: 'Volume / sem.',
      sortValue: (i) => i.weeklyHours,
      render: (item) => (
        <span className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
          {item.weeklyHours} h
        </span>
      ),
    },
    {
      key: 'teacher',
      header: 'Enseignant responsable',
      sortValue: (i) => i.teacherFullName ?? '',
      render: (item) =>
        item.teacherFullName ? (
          <div className="flex items-center gap-1.5 text-xs text-[var(--ui-text)]">
            <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{item.teacherFullName}</span>
            <span className="text-[var(--ui-text-secondary)] font-mono">
              · {item.teacherEmployeeCode}
            </span>
          </div>
        ) : (
          <Badge variant="warning">Non affecté</Badge>
        ),
    },
    {
      key: 'regime',
      header: 'Régime',
      sortValue: (i) => (i.isOptional ? 1 : 0),
      render: (item) => (
        <Badge variant={item.isOptional ? 'neutral' : 'info'}>
          {item.isOptional ? 'Optionnelle' : 'Obligatoire'}
        </Badge>
      ),
    },
    ...(canWrite && !isClosedYear
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (item: ClassSubjectItem) => (
              <div className="inline-flex items-center gap-1 justify-end">
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Modifier ${item.subjectName}`}
                  onClick={() => {
                    setEditingClassSubject(item);
                    setAssignModalOpen(true);
                  }}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Retirer ${item.subjectName}`}
                  onClick={() => setRemoveTarget(item)}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const catalogColumns: DataTableColumn<SubjectItem>[] = [
    {
      key: 'code',
      header: 'Code',
      sortValue: (s) => s.code,
      render: (sub) => (
        <Badge variant="primary" className="font-mono">
          {sub.code}
        </Badge>
      ),
    },
    {
      key: 'name',
      header: 'Intitulé',
      sortValue: (s) => s.name,
      render: (sub) => (
        <div>
          <p className="font-medium text-[var(--ui-text)]">{sub.name}</p>
          {sub.description && (
            <p className="text-xs text-[var(--ui-text-secondary)] truncate max-w-xs">
              {sub.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Pôle disciplinaire',
      sortValue: (s) => s.department,
      render: (sub) => (
        <span className="text-xs text-[var(--ui-text-secondary)]">{sub.department}</span>
      ),
    },
    {
      key: 'defaultCoefficient',
      header: 'Coeff. standard',
      sortValue: (s) => s.defaultCoefficient,
      render: (sub) => (
        <span className="font-mono font-semibold text-[var(--ui-text)] tabular-nums">
          {sub.defaultCoefficient}
        </span>
      ),
    },
    {
      key: 'assignedClassCount',
      header: 'Classes dotées',
      sortValue: (s) => s.assignedClassCount,
      render: (sub) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
          {sub.assignedClassCount} classe(s)
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      sortValue: (s) => (s.isActive ? 1 : 0),
      render: (sub) => <StatusIndicator active={sub.isActive} />,
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (sub: SubjectItem) => (
              <div className="inline-flex items-center gap-1.5 justify-end">
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    setEditingSubject(sub);
                    setSubjectModalOpen(true);
                  }}
                >
                  Modifier
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Supprimer ${sub.name}`}
                  title="Supprimer la matière"
                  onClick={() => {
                    setDeleteSubjectTarget(sub);
                    setForceDeleteSubjectWarning(
                      sub.assignedClassCount > 0
                        ? `Cette matière est attribuée à ${sub.assignedClassCount} classe(s). Sa suppression la retirera des programmes concernés ainsi que des évaluations liées.`
                        : null
                    );
                    setForceDeleteSubjectConfirm(false);
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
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
      title="Matières, Coefficients & Programmes"
      subtitle="Structurez le référentiel disciplinaire de l’établissement, fixez les coefficients par classe et affectez les enseignants responsables."
      actions={
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar">
            {canReadClasses && (
              <button
                type="button"
                onClick={() => setActiveTab('curriculum')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'curriculum'
                    ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                    : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                }`}
              >
                Programme par classe
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'catalog'
                  ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                  : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
              }`}
            >
              Référentiel ({subjectsQuery.data?.items.length ?? 0})
            </button>
          </div>

          {canWrite && (
            <Button
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => {
                setEditingSubject(null);
                setSubjectModalOpen(true);
              }}
            >
              Nouvelle matière
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* ONGLET 1 : PROGRAMME PAR CLASSE */}
        {activeTab === 'curriculum' && canReadClasses && (
          <div className="space-y-5">
            <Card>
              <CardContent className="p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-end gap-3">
                  {canReadYears && years.length > 0 && (
                    <FormField label="Année scolaire">
                      <Select
                        value={selectedYearId}
                        onChange={(e) => setSelectedYearId(Number(e.target.value))}
                        className="sm:w-48"
                      >
                        {years.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.name}{' '}
                            {y.status === 'ACTIVE'
                              ? '(Active)'
                              : y.status === 'CLOSED'
                                ? '(Clôturée)'
                                : ''}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  )}

                  <FormField label="Classe sélectionnée">
                    <Select
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(Number(e.target.value))}
                      disabled={filteredClasses.length === 0}
                      className="sm:min-w-[230px]"
                    >
                      {filteredClasses.length === 0 ? (
                        <option value={0}>Aucune classe disponible</option>
                      ) : (
                        filteredClasses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} — {c.levelName}
                          </option>
                        ))
                      )}
                    </Select>
                  </FormField>

                  {curriculum && (
                    <div className="text-xs text-[var(--ui-text-secondary)] pb-2">
                      {curriculum.classInfo.levelName}
                      {curriculum.classInfo.seriesName
                        ? ` · Série ${curriculum.classInfo.seriesName}`
                        : ''}
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {curriculum.classInfo.enrolledCount} élève(s)
                      </span>
                    </div>
                  )}
                </div>

                {canWrite && selectedClassId > 0 && !isClosedYear && (
                  <div className="flex flex-wrap items-center gap-2">
                    {copyCandidates.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Copy className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setCopySourceClassId(copyCandidates[0].id);
                          setCopyIncludeTeachers(true);
                          setCopyModalOpen(true);
                        }}
                      >
                        Copier depuis une classe
                      </Button>
                    )}
                    <Button
                      size="sm"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                      disabled={availableSubjects.length === 0}
                      onClick={() => {
                        setEditingClassSubject(null);
                        setAssignModalOpen(true);
                      }}
                    >
                      Ajouter au programme
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* KPI Synthèse du programme */}
            {selectedClassId > 0 && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                        Matières au programme
                      </p>
                      <p className="mt-1.5 text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                        {curriculumQuery.isLoading ? '—' : curriculum?.summary.subjectCount ?? 0}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                        {curriculum?.summary.mandatoryCount ?? 0} oblig. ·{' '}
                        {curriculum?.summary.optionalCount ?? 0} opt.
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                        Somme des coefficients
                      </p>
                      <p className="mt-1.5 text-2xl font-bold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums">
                        {curriculumQuery.isLoading ? '—' : curriculum?.summary.totalCoefficient ?? 0}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">
                        Base de calcul des moyennes
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                        Volume horaire hebdo
                      </p>
                      <p className="mt-1.5 text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                        {curriculumQuery.isLoading
                          ? '—'
                          : `${curriculum?.summary.totalWeeklyHours ?? 0} h`}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">
                        Heures d’enseignement / sem.
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                        Affectation enseignants
                      </p>
                      <p className="mt-1.5 text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                        {curriculumQuery.isLoading
                          ? '—'
                          : `${curriculum?.summary.assignedTeachersCount ?? 0} / ${curriculum?.summary.subjectCount ?? 0}`}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">
                        {(curriculum?.summary.unassignedTeachersCount ?? 0) > 0
                          ? `${curriculum?.summary.unassignedTeachersCount} matière(s) sans professeur`
                          : 'Couverture complète'}
                      </p>
                    </CardContent>
                  </Card>
                </div>

                {curriculumQuery.isError ? (
                  <ErrorBanner
                    message="Impossible de charger le programme de cette classe."
                    onRetry={() => curriculumQuery.refetch()}
                  />
                ) : (
                  <DataTable
                    rows={curriculum?.items ?? []}
                    columns={curriculumColumns}
                    getRowKey={(i) => i.id}
                    isLoading={curriculumQuery.isLoading}
                    skeletonRows={5}
                    emptyTitle={`Aucune matière configurée pour ${curriculum?.classInfo.name ?? 'cette classe'}`}
                    emptyDescription="Associez les matières du référentiel avec leur coefficient, leur volume horaire et l’enseignant titulaire."
                    emptyAction={
                      canWrite && !isClosedYear ? (
                        <Button
                          leftIcon={<Plus className="w-4 h-4" />}
                          onClick={() => {
                            if ((activeSubjectsQuery.data?.items.length ?? 0) === 0) {
                              setEditingSubject(null);
                              setSubjectModalOpen(true);
                            } else {
                              setEditingClassSubject(null);
                              setAssignModalOpen(true);
                            }
                          }}
                        >
                          {(activeSubjectsQuery.data?.items.length ?? 0) === 0
                            ? 'Créer une première matière'
                            : 'Ajouter une matière'}
                        </Button>
                      ) : undefined
                    }
                    renderMobileCard={(item) => (
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Badge variant="primary" className="font-mono shrink-0">
                                {item.subjectCode}
                              </Badge>
                              <span className="text-sm font-semibold text-[var(--ui-text)] truncate">
                                {item.subjectName}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                              {item.subjectDepartment} ·{' '}
                              {item.isOptional ? 'Optionnelle' : 'Obligatoire'}
                            </p>
                          </div>
                          <div className="text-right font-mono text-xs tabular-nums shrink-0">
                            <p className="font-bold text-[var(--ui-text)]">
                              Coeff. {item.coefficient}
                            </p>
                            <p className="text-[var(--ui-text-secondary)]">
                              {item.weeklyHours} h/sem.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="text-xs min-w-0">
                            {item.teacherFullName ? (
                              <span className="inline-flex items-center gap-1.5 text-[var(--ui-text)] truncate">
                                <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="truncate font-medium">
                                  {item.teacherFullName}
                                </span>
                              </span>
                            ) : (
                              <Badge variant="warning">Non affecté</Badge>
                            )}
                          </div>

                          {canWrite && !isClosedYear && (
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <Button
                                size="xs"
                                variant="outline"
                                aria-label={`Modifier ${item.subjectName}`}
                                onClick={() => {
                                  setEditingClassSubject(item);
                                  setAssignModalOpen(true);
                                }}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                aria-label={`Retirer ${item.subjectName}`}
                                onClick={() => setRemoveTarget(item)}
                                className="text-red-600 dark:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  />
                )}
              </>
            )}

            {filteredClasses.length === 0 && !classesQuery.isLoading && (
              <EmptyState
                icon={<BookOpen className="w-6 h-6" />}
                title="Aucune classe ouverte sur cette année"
                description="Créez d’abord des classes dans le module Classes & Niveaux avant de configurer leur programme."
              />
            )}
          </div>
        )}

        {/* ONGLET 2 : RÉFÉRENTIEL DES MATIÈRES */}
        {activeTab === 'catalog' && (
          <div className="space-y-5">
            <Card>
              <CardContent className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 max-w-md">
                  <Input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    leftIcon={<Search className="w-4 h-4" />}
                    placeholder="Rechercher par code (MATH) ou intitulé..."
                  />
                </div>

                <Select
                  aria-label="Filtrer par pôle disciplinaire"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  className="sm:w-56"
                >
                  <option value="">Tous les pôles</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </Select>
              </CardContent>
            </Card>

            {subjectsQuery.isError ? (
              <ErrorBanner
                message="Impossible de charger le référentiel des matières."
                onRetry={() => subjectsQuery.refetch()}
              />
            ) : (
              <DataTable
                rows={subjectsQuery.data?.items ?? []}
                columns={catalogColumns}
                getRowKey={(s) => s.id}
                isLoading={subjectsQuery.isLoading}
                skeletonRows={5}
                emptyTitle="Aucune matière répertoriée"
                emptyDescription="Ajoutez les matières enseignées dans votre établissement (Mathématiques, Français, Physique-Chimie, Anglais...) pour pouvoir les affecter aux classes."
                emptyAction={
                  canWrite ? (
                    <Button
                      leftIcon={<Plus className="w-4 h-4" />}
                      onClick={() => {
                        setEditingSubject(null);
                        setSubjectModalOpen(true);
                      }}
                    >
                      Créer une matière
                    </Button>
                  ) : undefined
                }
                renderMobileCard={(sub) => (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge variant="primary" className="font-mono shrink-0">
                            {sub.code}
                          </Badge>
                          <p className="font-semibold text-[var(--ui-text)] truncate">{sub.name}</p>
                        </div>
                        <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                          {sub.department} · Coeff. std{' '}
                          <span className="font-mono tabular-nums font-medium text-[var(--ui-text)]">
                            {sub.defaultCoefficient}
                          </span>{' '}
                          · <span className="font-mono tabular-nums">{sub.assignedClassCount} cl.</span>
                        </p>
                        {sub.description && (
                          <p className="mt-1 text-xs text-[var(--ui-text-secondary)] line-clamp-2">
                            {sub.description}
                          </p>
                        )}
                      </div>
                      <StatusIndicator active={sub.isActive} />
                    </div>

                    {canWrite && (
                      <div className="pt-1 flex justify-end gap-2">
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => {
                            setEditingSubject(sub);
                            setSubjectModalOpen(true);
                          }}
                        >
                          Modifier
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          aria-label={`Supprimer ${sub.name}`}
                          onClick={() => {
                            setDeleteSubjectTarget(sub);
                            setForceDeleteSubjectWarning(
                              sub.assignedClassCount > 0
                                ? `Cette matière est attribuée à ${sub.assignedClassCount} classe(s). Sa suppression la retirera des programmes concernés ainsi que des évaluations liées.`
                                : null
                            );
                            setForceDeleteSubjectConfirm(false);
                          }}
                          className="text-red-600 dark:text-red-400"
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
        )}
      </div>

      {/* Modal Création / Édition Matière */}
      <Modal
        open={subjectModalOpen}
        onClose={() => {
          setSubjectModalOpen(false);
          setEditingSubject(null);
        }}
        title={editingSubject ? `Modifier ${editingSubject.name}` : 'Nouvelle matière'}
        subtitle="Définissez le code, le pôle disciplinaire et le coefficient par défaut."
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setSubjectModalOpen(false);
                setEditingSubject(null);
              }}
            >
              Annuler
            </Button>
            <Button
              type="submit"
              form="subject-catalog-form"
              loading={saveSubjectMutation.isPending}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="subject-catalog-form"
          onSubmit={subjectForm.handleSubmit((vals) => saveSubjectMutation.mutate(vals))}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Code" required error={subjectForm.formState.errors.code?.message}>
              <Input
                type="text"
                placeholder="ex: MATH"
                className="font-mono uppercase"
                hasError={Boolean(subjectForm.formState.errors.code)}
                {...subjectForm.register('code')}
              />
            </FormField>

            <FormField
              label="Intitulé officiel"
              required
              className="sm:col-span-2"
              error={subjectForm.formState.errors.name?.message}
            >
              <Input
                type="text"
                placeholder="ex: Mathématiques"
                hasError={Boolean(subjectForm.formState.errors.name)}
                {...subjectForm.register('name')}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Pôle disciplinaire" required>
              <Select {...subjectForm.register('department')}>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Coefficient par défaut"
              required
              error={subjectForm.formState.errors.defaultCoefficient?.message}
            >
              <Input
                type="text"
                inputMode="decimal"
                className="font-mono"
                hasError={Boolean(subjectForm.formState.errors.defaultCoefficient)}
                {...subjectForm.register('defaultCoefficient')}
              />
            </FormField>
          </div>

          <FormField label="Description / Objectifs">
            <Textarea
              rows={2}
              placeholder="Précisions sur le programme ou les épreuves..."
              {...subjectForm.register('description')}
            />
          </FormField>

          {editingSubject && (
            <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ui-text)] cursor-pointer pt-1">
              <input
                type="checkbox"
                {...subjectForm.register('isActive')}
                className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600"
              />
              <span>Matière active dans l’établissement</span>
            </label>
          )}
        </form>
      </Modal>

      {/* Modal Affectation Matière à la Classe */}
      <Modal
        open={assignModalOpen}
        onClose={() => {
          setAssignModalOpen(false);
          setEditingClassSubject(null);
        }}
        title={
          editingClassSubject
            ? `Modifier ${editingClassSubject.subjectName}`
            : `Ajouter au programme · ${curriculum?.classInfo.name ?? ''}`
        }
        subtitle="Coefficient, volume horaire hebdomadaire et enseignant titulaire."
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setAssignModalOpen(false);
                setEditingClassSubject(null);
              }}
            >
              Annuler
            </Button>
            <Button
              type="submit"
              form="assign-subject-form"
              loading={saveAssignmentMutation.isPending}
            >
              Valider
            </Button>
          </>
        }
      >
        <form
          id="assign-subject-form"
          onSubmit={assignForm.handleSubmit((vals) => saveAssignmentMutation.mutate(vals))}
          className="space-y-4"
        >
          {!editingClassSubject && (
            <FormField
              label="Matière"
              required
              error={assignForm.formState.errors.subjectId?.message}
            >
              <Select
                hasError={Boolean(assignForm.formState.errors.subjectId)}
                {...assignForm.register('subjectId', {
                  onChange: (e) => {
                    const sub = availableSubjects.find(
                      (s) => String(s.id) === e.target.value
                    );
                    if (sub) {
                      assignForm.setValue('coefficient', String(sub.defaultCoefficient));
                    }
                  },
                })}
              >
                {availableSubjects.length === 0 && (
                  <option value="">Toutes les matières actives sont déjà affectées</option>
                )}
                {availableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.code}] {s.name} (coeff. std {s.defaultCoefficient})
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          <FormField label="Enseignant responsable">
            <Select {...assignForm.register('teacherId')}>
              <option value="">Non affecté pour le moment</option>
              {(teachersQuery.data?.items ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.lastName} {t.firstName} ({t.specialty} · {t.employeeCode})
                </option>
              ))}
            </Select>
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label="Coefficient dans la classe"
              required
              error={assignForm.formState.errors.coefficient?.message}
            >
              <Input
                type="text"
                inputMode="decimal"
                className="font-mono"
                hasError={Boolean(assignForm.formState.errors.coefficient)}
                {...assignForm.register('coefficient')}
              />
            </FormField>

            <FormField
              label="Heures par semaine"
              required
              error={assignForm.formState.errors.weeklyHours?.message}
            >
              <Input
                type="text"
                inputMode="decimal"
                className="font-mono"
                hasError={Boolean(assignForm.formState.errors.weeklyHours)}
                {...assignForm.register('weeklyHours')}
              />
            </FormField>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ui-text)] cursor-pointer pt-1">
            <input
              type="checkbox"
              {...assignForm.register('isOptional')}
              className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600"
            />
            <span>Enseignement optionnel / facultatif</span>
          </label>
        </form>
      </Modal>

      {/* Modal Copie de programme */}
      <Modal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        title="Copier un programme existant"
        subtitle={`Importe les matières et coefficients manquants vers ${curriculum?.classInfo.name ?? ''}.`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCopyModalOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={copySourceClassId === 0}
              loading={copyMutation.isPending}
              onClick={() => copyMutation.mutate()}
            >
              Copier le programme
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Classe modèle">
            <Select
              value={copySourceClassId}
              onChange={(e) => setCopySourceClassId(Number(e.target.value))}
            >
              {copyCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.levelName} ({c.academicYearName})
                </option>
              ))}
            </Select>
          </FormField>

          <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ui-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={copyIncludeTeachers}
              onChange={(e) => setCopyIncludeTeachers(e.target.checked)}
              className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600"
            />
            <span>Conserver également les enseignants affectés</span>
          </label>
        </div>
      </Modal>

      {/* Confirmation suppression matière du programme */}
      <ConfirmModal
        open={Boolean(removeTarget)}
        title="Retirer cette matière du programme ?"
        description={
          removeTarget
            ? `La matière « ${removeTarget.subjectName} » sera retirée du programme de ${removeTarget.className}.`
            : ''
        }
        confirmLabel="Retirer"
        danger
        isPending={removeMutation.isPending}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            removeMutation.mutate(removeTarget.id);
          }
        }}
      />

      {/* Modal Suppression matière du référentiel (avec avertissement 409) */}
      <Modal
        open={Boolean(deleteSubjectTarget)}
        onClose={() => {
          if (deleteSubjectMutation.isPending) return;
          setDeleteSubjectTarget(null);
          setForceDeleteSubjectWarning(null);
          setForceDeleteSubjectConfirm(false);
        }}
        title={
          deleteSubjectTarget
            ? `Supprimer la matière « ${deleteSubjectTarget.name} » ?`
            : 'Supprimer la matière'
        }
        subtitle={
          deleteSubjectTarget
            ? `Code ${deleteSubjectTarget.code} · Cette suppression du référentiel est définitive.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={deleteSubjectMutation.isPending}
              onClick={() => {
                setDeleteSubjectTarget(null);
                setForceDeleteSubjectWarning(null);
                setForceDeleteSubjectConfirm(false);
              }}
            >
              Annuler
            </Button>
            <Button
              variant="danger"
              loading={deleteSubjectMutation.isPending}
              disabled={Boolean(forceDeleteSubjectWarning) && !forceDeleteSubjectConfirm}
              onClick={() =>
                deleteSubjectTarget &&
                deleteSubjectMutation.mutate({
                  id: deleteSubjectTarget.id,
                  force: Boolean(forceDeleteSubjectWarning),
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
            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <p className="text-xs text-[var(--ui-text-secondary)] leading-relaxed">
              La matière sera retirée définitivement du référentiel disciplinaire.
            </p>
          </div>

          {forceDeleteSubjectWarning && (
            <div className="space-y-3">
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 rounded-xl text-xs text-red-900 dark:text-red-200 leading-relaxed">
                {forceDeleteSubjectWarning}
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceDeleteSubjectConfirm}
                  onChange={(e) => setForceDeleteSubjectConfirm(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-[var(--ui-border)] accent-red-600"
                />
                <span>
                  Confirmer le retrait définitif de cette matière des programmes de classe et la
                  suppression des évaluations associées.
                </span>
              </label>
            </div>
          )}
        </div>
      </Modal>
    </AppLayout>
  );
}
