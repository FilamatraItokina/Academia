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
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ClassContextTabs } from '../../components/ui/ClassContextTabs.tsx';
import {
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  StatusIndicator,
  TableSkeleton,
} from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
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

const SERIES_GROUP_OPTIONS = [
  { value: 'GENERAL', label: 'Général' },
  { value: 'SCIENTIFIC', label: 'Scientifique (S)' },
  { value: 'LITERARY', label: 'Littéraire (L)' },
  { value: 'OSE', label: 'OSE / Économique' },
  { value: 'TECHNICAL', label: 'Technique' },
] as const;

const COLOR_SWATCHES = [
  '#2563EB',
  '#4F46E5',
  '#0891B2',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#475569',
] as const;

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
  seriesGroup: z.enum(['GENERAL', 'SCIENTIFIC', 'LITERARY', 'OSE', 'TECHNICAL']),
  displayOrder: z.string(),
  color: z.string(),
  disciplineColor: z.string(),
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
  const {
    yearId: selectedYearId,
    classId: selectedClassId,
    setYearId: setSelectedYearId,
    setClassId: setSelectedClassId,
  } = useWorkspace();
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

  const filteredClasses =
    selectedYearId > 0
      ? allClasses.filter((c) => c.academicYearId === selectedYearId)
      : allClasses;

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
      seriesGroup: 'GENERAL',
      displayOrder: '0',
      color: '#2563EB',
      disciplineColor: '#4F46E5',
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
        seriesGroup: editingSubject.seriesGroup ?? 'GENERAL',
        displayOrder: String(editingSubject.displayOrder ?? 0),
        color: editingSubject.color ?? '#2563EB',
        disciplineColor: editingSubject.disciplineColor ?? '#4F46E5',
        isActive: editingSubject.isActive,
      });
    } else {
      subjectForm.reset({
        code: '',
        name: '',
        department: 'Sciences',
        defaultCoefficient: '2',
        description: '',
        seriesGroup: 'GENERAL',
        displayOrder: '0',
        color: '#2563EB',
        disciplineColor: '#4F46E5',
        isActive: true,
      });
    }
  }, [subjectModalOpen, editingSubject, subjectForm]);

  const saveSubjectMutation = useMutation({
    mutationFn: (values: SubjectFormValues) => {
      const defaultCoefficient = parseDecimalInput(values.defaultCoefficient);
      const parsedOrder = Number.parseInt(values.displayOrder, 10);
      const displayOrder = Number.isFinite(parsedOrder) && parsedOrder >= 0 ? parsedOrder : 0;
      const colorVal = /^#[0-9A-Fa-f]{6}$/.test(values.color.trim()) ? values.color.trim() : null;
      const discColorVal = /^#[0-9A-Fa-f]{6}$/.test(values.disciplineColor.trim())
        ? values.disciplineColor.trim()
        : null;
      if (editingSubject) {
        return apiFetch<SubjectItem>(`/subjects/${editingSubject.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            code: values.code.trim().toUpperCase(),
            name: values.name.trim(),
            department: values.department.trim(),
            defaultCoefficient,
            description: values.description.trim(),
            seriesGroup: values.seriesGroup,
            displayOrder,
            color: colorVal,
            disciplineColor: discColorVal,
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
          seriesGroup: values.seriesGroup,
          displayOrder,
          color: colorVal,
          disciplineColor: discColorVal,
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
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      queryClient.invalidateQueries({ queryKey: ['grades-assessment-groups'] });
      setAssignModalOpen(false);
      setEditingClassSubject(null);
      const count = saved.syncedClassesCount ?? 1;
      toast.success(
        editingClassSubject
          ? count > 1
            ? `Affectation mise à jour (programme synchronisé sur ${count} classes).`
            : 'Affectation mise à jour.'
          : count > 1
            ? `Matière ajoutée et synchronisée sur ${count} classes du même niveau/série.`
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
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      queryClient.invalidateQueries({ queryKey: ['grades-assessment-groups'] });
      setRemoveTarget(null);
      const cohortCount = curriculumQuery.data?.classInfo.cohortClassCount ?? 1;
      toast.success(
        cohortCount > 1
          ? `Matière retirée des ${cohortCount} classes du même niveau/série.`
          : 'Matière retirée du programme.'
      );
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
      queryClient.invalidateQueries({ queryKey: ['class-curriculum'] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      setCopyModalOpen(false);
      toast.success(
        `${res.copiedCount} matière(s) copiée(s) depuis ${res.sourceClassName} (synchronisée(s) sur ${res.targetClassName}).`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la copie.');
    },
  });

  const curriculum = curriculumQuery.data;
  const isClosedYear = curriculum?.classInfo.academicYearStatus === 'CLOSED';
  const copyCandidates = allClasses.filter((c) => c.id !== selectedClassId);

  return (
    <AppLayout
      headerAction={
        canWrite ? (
          <button
            type="button"
            onClick={() => {
              setEditingSubject(null);
              setSubjectModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle matière
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <ClassContextTabs
          active="subjects"
          classIdOverride={selectedClassId}
          yearIdOverride={selectedYearId}
          classNameLabel={curriculum?.classInfo.name}
        />
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Matières, Coefficients & Programmes
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Structurez le référentiel disciplinaire de l’établissement, fixez les coefficients par classe et affectez les enseignants responsables.
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md self-start md:self-auto overflow-x-auto no-scrollbar max-w-full">
            {canReadClasses && (
              <button
                type="button"
                onClick={() => setActiveTab('curriculum')}
                className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'curriculum'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Programme par classe
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'catalog'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Référentiel des matières ({subjectsQuery.data?.items.length ?? 0})
            </button>
          </div>
        </div>

        {/* ONGLET 1 : PROGRAMME PAR CLASSE */}
        {activeTab === 'curriculum' && canReadClasses && (
          <div className="space-y-6">
            {/* Barre de sélection année / classe */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-end gap-3">
                {canReadYears && years.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Année scolaire
                    </label>
                    <select
                      value={selectedYearId}
                      onChange={(e) => setSelectedYearId(Number(e.target.value))}
                      className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-800 dark:text-slate-200"
                    >
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name} {y.status === 'ACTIVE' ? '(Active)' : y.status === 'CLOSED' ? '(Clôturée)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Classe sélectionnée
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(Number(e.target.value))}
                    disabled={filteredClasses.length === 0}
                    className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100 font-medium sm:min-w-[210px]"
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
                  </select>
                </div>

                {curriculum && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 pb-1">
                    {curriculum.classInfo.levelName}
                    {curriculum.classInfo.seriesName ? ` · Série ${curriculum.classInfo.seriesName}` : ''}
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
                    <button
                      type="button"
                      onClick={() => {
                        setCopySourceClassId(copyCandidates[0].id);
                        setCopyIncludeTeachers(true);
                        setCopyModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copier depuis une classe
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingClassSubject(null);
                      setAssignModalOpen(true);
                    }}
                    disabled={availableSubjects.length === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter au programme
                  </button>
                </div>
              )}
            </div>

            {curriculum && curriculum.classInfo.cohortClassCount > 1 && (
              <div className="px-4 py-2.5 rounded-lg border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs text-indigo-950 dark:text-indigo-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Programme partagé automatiquement : <strong>{curriculum.classInfo.cohortLabel}</strong> —{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {curriculum.classInfo.cohortClassCount}
                  </span>{' '}
                  classes synchronisées ({curriculum.classInfo.cohortClassNames.join(', ')}).
                </span>
                <span className="text-[11px] text-indigo-800/80 dark:text-indigo-300">
                  Les enseignants restent propres à chaque classe.
                </span>
              </div>
            )}

            {/* Synthèse du programme */}
            {selectedClassId > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/30">
                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Matières au programme</p>
                    <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {curriculumQuery.isLoading ? '—' : curriculum?.summary.subjectCount ?? 0}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {curriculum?.summary.mandatoryCount ?? 0} oblig. · {curriculum?.summary.optionalCount ?? 0} opt.
                    </p>
                  </div>

                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Somme des coefficients</p>
                    <p className="mt-1 text-xl sm:text-2xl font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                      {curriculumQuery.isLoading ? '—' : curriculum?.summary.totalCoefficient ?? 0}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Base de calcul des moyennes</p>
                  </div>

                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Volume horaire hebdo</p>
                    <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {curriculumQuery.isLoading ? '—' : `${curriculum?.summary.totalWeeklyHours ?? 0} h`}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Heures d’enseignement / sem.</p>
                  </div>

                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Affectation enseignants</p>
                    <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {curriculumQuery.isLoading
                        ? '—'
                        : `${curriculum?.summary.assignedTeachersCount ?? 0} / ${curriculum?.summary.subjectCount ?? 0}`}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {(curriculum?.summary.unassignedTeachersCount ?? 0) > 0
                        ? `${curriculum?.summary.unassignedTeachersCount} matière(s) sans professeur`
                        : 'Couverture complète'}
                    </p>
                  </div>
                </div>

                {curriculumQuery.isLoading ? (
                  <div className="p-6">
                    <TableSkeleton rows={4} cols={5} />
                  </div>
                ) : curriculumQuery.isError ? (
                  <div className="p-6">
                    <ErrorBanner
                      message="Impossible de charger le programme de cette classe."
                      onRetry={() => curriculumQuery.refetch()}
                    />
                  </div>
                ) : !curriculum || curriculum.items.length === 0 ? (
                  <div className="p-8 text-center">
                    <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
                    <h3 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Aucune matière configurée pour {curriculum?.classInfo.name ?? 'cette classe'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Associez les matières du référentiel avec leur coefficient, leur volume horaire et l’enseignant titulaire.
                    </p>
                    {canWrite && !isClosedYear && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if ((activeSubjectsQuery.data?.items.length ?? 0) === 0) {
                              setEditingSubject(null);
                              setSubjectModalOpen(true);
                            } else {
                              setEditingClassSubject(null);
                              setAssignModalOpen(true);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {(activeSubjectsQuery.data?.items.length ?? 0) === 0
                            ? 'Créer une première matière'
                            : 'Ajouter une matière'}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Mobile curriculum cards */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                      {curriculum.items.map((item) => (
                        <div key={item.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                                  {item.subjectCode}
                                </span>
                                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {item.subjectName}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {item.subjectDepartment} · {item.isOptional ? 'Optionnelle' : 'Obligatoire'}
                              </p>
                            </div>
                            <div className="text-right font-mono text-xs tabular-nums shrink-0">
                              <p className="font-bold text-slate-900 dark:text-slate-100">
                                Coeff. {item.coefficient}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400">{item.weeklyHours} h/sem.</p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <div className="text-xs min-w-0">
                              {item.teacherFullName ? (
                                <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200 truncate">
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span className="truncate font-medium">{item.teacherFullName}</span>
                                </span>
                              ) : (
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                  Non affecté
                                </span>
                              )}
                            </div>

                            {canWrite && !isClosedYear && (
                              <div className="inline-flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingClassSubject(item);
                                    setAssignModalOpen(true);
                                  }}
                                  aria-label={`Modifier ${item.subjectName}`}
                                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRemoveTarget(item)}
                                  aria-label={`Retirer ${item.subjectName}`}
                                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/60 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop curriculum table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                            <th className="py-3 px-6">Matière</th>
                            <th className="py-3 px-4">Pôle</th>
                            <th className="py-3 px-4">Coefficient</th>
                            <th className="py-3 px-4">Volume / sem.</th>
                            <th className="py-3 px-4">Enseignant responsable</th>
                            <th className="py-3 px-4">Régime</th>
                            {canWrite && !isClosedYear && (
                              <th className="py-3 px-6 text-right">Actions</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                          {curriculum.items.map((item) => (
                            <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                              <td className="py-3.5 px-6">
                                <div className="flex items-center gap-2.5">
                                  <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                    {item.subjectCode}
                                  </span>
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {item.subjectName}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                                {item.subjectDepartment}
                              </td>
                              <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {item.coefficient}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                                {item.weeklyHours} h
                              </td>
                              <td className="py-3.5 px-4 text-xs">
                                {item.teacherFullName ? (
                                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                                    <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span className="font-medium">{item.teacherFullName}</span>
                                    <span className="text-slate-400 font-mono">
                                      · {item.teacherEmployeeCode}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                                    Non affecté
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-xs">
                                <span
                                  className={
                                    item.isOptional
                                      ? 'text-slate-500 dark:text-slate-400 font-medium'
                                      : 'text-slate-800 dark:text-slate-200 font-medium'
                                  }
                                >
                                  {item.isOptional ? 'Optionnelle' : 'Obligatoire'}
                                </span>
                              </td>
                              {canWrite && !isClosedYear && (
                                <td className="py-3.5 px-6 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingClassSubject(item);
                                        setAssignModalOpen(true);
                                      }}
                                      aria-label={`Modifier ${item.subjectName}`}
                                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRemoveTarget(item)}
                                      aria-label={`Retirer ${item.subjectName}`}
                                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {filteredClasses.length === 0 && !classesQuery.isLoading && (
              <EmptyState
                title="Aucune classe ouverte sur cette année"
                description="Créez d’abord des classes dans le module Classes & Niveaux avant de configurer leur programme."
              />
            )}
          </div>
        )}

        {/* ONGLET 2 : RÉFÉRENTIEL DES MATIÈRES */}
        {activeTab === 'catalog' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Rechercher par code (MATH) ou intitulé..."
                  className="w-full pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <select
                aria-label="Filtrer par pôle disciplinaire"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-700 dark:text-slate-300"
              >
                <option value="">Tous les pôles</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            {subjectsQuery.isLoading ? (
              <TableSkeleton rows={5} cols={5} />
            ) : subjectsQuery.isError ? (
              <ErrorBanner
                message="Impossible de charger le référentiel des matières."
                onRetry={() => subjectsQuery.refetch()}
              />
            ) : (subjectsQuery.data?.items.length ?? 0) === 0 ? (
              <EmptyState
                title="Aucune matière répertoriée"
                description="Ajoutez les matières enseignées dans votre établissement (Mathématiques, Français, Physique-Chimie, Anglais...) pour pouvoir les affecter aux classes."
                action={
                  canWrite ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubject(null);
                        setSubjectModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Créer une matière
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                {/* Mobile catalog cards */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {subjectsQuery.data?.items.map((sub) => (
                    <div key={sub.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                              {sub.code}
                            </span>
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {sub.name}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {sub.department} · Coeff. std{' '}
                            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                              {sub.defaultCoefficient}
                            </span>{' '}
                            · <span className="font-mono tabular-nums">{sub.assignedClassCount} cl.</span>
                          </p>
                          {sub.description && (
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                              {sub.description}
                            </p>
                          )}
                        </div>
                        <StatusIndicator active={sub.isActive} />
                      </div>

                      {canWrite && (
                        <div className="pt-1 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubject(sub);
                              setSubjectModalOpen(true);
                            }}
                            className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteSubjectTarget(sub);
                              setForceDeleteSubjectWarning(
                                sub.assignedClassCount > 0
                                  ? `Cette matière est attribuée à ${sub.assignedClassCount} classe(s). Sa suppression la retirera des programmes concernés ainsi que des évaluations liées.`
                                  : null
                              );
                              setForceDeleteSubjectConfirm(false);
                            }}
                            aria-label={`Supprimer ${sub.name}`}
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop catalog table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                        <th className="py-3 px-6">Code</th>
                        <th className="py-3 px-4">Intitulé</th>
                        <th className="py-3 px-4">Pôle disciplinaire</th>
                        <th className="py-3 px-4">Coeff. standard</th>
                        <th className="py-3 px-4">Classes dotées</th>
                        <th className="py-3 px-4">Statut</th>
                        {canWrite && <th className="py-3 px-6 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {subjectsQuery.data?.items.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                          <td className="py-3.5 px-6 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                            {sub.code}
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{sub.name}</p>
                            {sub.description && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                                {sub.description}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                            {sub.department}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {sub.defaultCoefficient}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                            {sub.assignedClassCount} classe(s)
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusIndicator active={sub.isActive} />
                          </td>
                          {canWrite && (
                            <td className="py-3.5 px-6 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSubject(sub);
                                    setSubjectModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded cursor-pointer"
                                >
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteSubjectTarget(sub);
                                    setForceDeleteSubjectWarning(
                                      sub.assignedClassCount > 0
                                        ? `Cette matière est attribuée à ${sub.assignedClassCount} classe(s). Sa suppression la retirera des programmes concernés ainsi que des évaluations liées.`
                                        : null
                                    );
                                    setForceDeleteSubjectConfirm(false);
                                  }}
                                  aria-label={`Supprimer ${sub.name}`}
                                  title="Supprimer la matière"
                                  className="inline-flex items-center justify-center p-1.5 text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Création / Édition Matière */}
      {subjectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingSubject ? `Modifier ${editingSubject.name}` : 'Nouvelle matière'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setSubjectModalOpen(false);
                  setEditingSubject(null);
                }}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={subjectForm.handleSubmit((vals) => saveSubjectMutation.mutate(vals))}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Code *
                  </label>
                  <input
                    type="text"
                    {...subjectForm.register('code')}
                    placeholder="ex: MATH"
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono uppercase bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                  {subjectForm.formState.errors.code && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {subjectForm.formState.errors.code.message}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Intitulé officiel *
                  </label>
                  <input
                    type="text"
                    {...subjectForm.register('name')}
                    placeholder="ex: Mathématiques"
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                  {subjectForm.formState.errors.name && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {subjectForm.formState.errors.name.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pôle disciplinaire *
                  </label>
                  <select
                    {...subjectForm.register('department')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  >
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Coefficient par défaut *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...subjectForm.register('defaultCoefficient')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                  {subjectForm.formState.errors.defaultCoefficient && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {subjectForm.formState.errors.defaultCoefficient.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Groupe / Série prioritaire
                  </label>
                  <select
                    {...subjectForm.register('seriesGroup')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  >
                    {SERIES_GROUP_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ordre d’affichage (bulletins)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    {...subjectForm.register('displayOrder')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Couleur matière (emploi du temps)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      {...subjectForm.register('color')}
                      className="w-9 h-9 p-0.5 rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 cursor-pointer shrink-0"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => subjectForm.setValue('color', hex)}
                          aria-label={`Choisir ${hex}`}
                          className="w-5 h-5 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Couleur discipline / pôle
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      {...subjectForm.register('disciplineColor')}
                      className="w-9 h-9 p-0.5 rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 cursor-pointer shrink-0"
                    />
                    <input
                      type="text"
                      {...subjectForm.register('disciplineColor')}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description / Objectifs
                </label>
                <textarea
                  rows={2}
                  {...subjectForm.register('description')}
                  placeholder="Précisions sur le programme ou les épreuves..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                />
              </div>

              {editingSubject && (
                <label className="flex items-center gap-2.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    {...subjectForm.register('isActive')}
                    className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400"
                  />
                  Matière active dans l’établissement
                </label>
              )}

              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSubjectModalOpen(false);
                    setEditingSubject(null);
                  }}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveSubjectMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
                >
                  {saveSubjectMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Affectation Matière à la Classe */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editingClassSubject
                    ? `Modifier ${editingClassSubject.subjectName}`
                    : `Ajouter au programme · ${curriculum?.classInfo.name ?? ''}`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Coefficient, volume horaire hebdomadaire et enseignant titulaire.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAssignModalOpen(false);
                  setEditingClassSubject(null);
                }}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={assignForm.handleSubmit((vals) => saveAssignmentMutation.mutate(vals))}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              {!editingClassSubject && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Matière *
                  </label>
                  <select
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
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  >
                    {availableSubjects.length === 0 && (
                      <option value="">Toutes les matières actives sont déjà affectées</option>
                    )}
                    {availableSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.code}] {s.name} (coeff. std {s.defaultCoefficient})
                      </option>
                    ))}
                  </select>
                  {assignForm.formState.errors.subjectId && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {assignForm.formState.errors.subjectId.message}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enseignant responsable
                </label>
                <select
                  {...assignForm.register('teacherId')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                >
                  <option value="">Non affecté pour le moment</option>
                  {(teachersQuery.data?.items ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.lastName} {t.firstName} ({t.specialty} · {t.employeeCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Coefficient dans la classe *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...assignForm.register('coefficient')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                  {assignForm.formState.errors.coefficient && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {assignForm.formState.errors.coefficient.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Heures par semaine *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...assignForm.register('weeklyHours')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                  {assignForm.formState.errors.weeklyHours && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {assignForm.formState.errors.weeklyHours.message}
                    </p>
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  {...assignForm.register('isOptional')}
                  className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400"
                />
                Enseignement optionnel / facultatif
              </label>

              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAssignModalOpen(false);
                    setEditingClassSubject(null);
                  }}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveAssignmentMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
                >
                  {saveAssignmentMutation.isPending ? 'Enregistrement...' : 'Valider'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Copie de programme */}
      {copyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 animate-slide-up"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Copier un programme existant
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Importe les matières et coefficients manquants vers {curriculum?.classInfo.name}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Classe modèle
              </label>
              <select
                value={copySourceClassId}
                onChange={(e) => setCopySourceClassId(Number(e.target.value))}
                className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
              >
                {copyCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.levelName} ({c.academicYearName})
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={copyIncludeTeachers}
                onChange={(e) => setCopyIncludeTeachers(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400"
              />
              Conserver également les enseignants affectés
            </label>

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={copyMutation.isPending || copySourceClassId === 0}
                onClick={() => copyMutation.mutate()}
                className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
              >
                {copyMutation.isPending ? 'Copie en cours...' : 'Copier le programme'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation suppression matière du programme */}
      <ConfirmModal
        open={Boolean(removeTarget)}
        title="Retirer cette matière du programme ?"
        description={
          removeTarget
            ? curriculum && curriculum.classInfo.cohortClassCount > 1
              ? `La matière « ${removeTarget.subjectName} » sera retirée des ${curriculum.classInfo.cohortClassCount} classes du niveau ${curriculum.classInfo.cohortLabel} (${curriculum.classInfo.cohortClassNames.join(', ')}).`
              : `La matière « ${removeTarget.subjectName} » sera retirée du programme de ${removeTarget.className}.`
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

      {deleteSubjectTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-xl shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 animate-slide-up"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Supprimer la matière « {deleteSubjectTarget.name} » ?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Code <span className="font-mono">{deleteSubjectTarget.code}</span>. Cette
                  suppression du référentiel est définitive.
                </p>
              </div>
            </div>

            {forceDeleteSubjectWarning && (
              <div className="space-y-3">
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 rounded-lg text-xs text-red-900 dark:text-red-200 leading-relaxed">
                  {forceDeleteSubjectWarning}
                </div>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceDeleteSubjectConfirm}
                    onChange={(e) => setForceDeleteSubjectConfirm(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-red-600"
                  />
                  <span>
                    Confirmer le retrait définitif de cette matière des programmes de classe et la
                    suppression des évaluations associées.
                  </span>
                </label>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleteSubjectMutation.isPending}
                onClick={() => {
                  setDeleteSubjectTarget(null);
                  setForceDeleteSubjectWarning(null);
                  setForceDeleteSubjectConfirm(false);
                }}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={
                  deleteSubjectMutation.isPending ||
                  (Boolean(forceDeleteSubjectWarning) && !forceDeleteSubjectConfirm)
                }
                onClick={() =>
                  deleteSubjectMutation.mutate({
                    id: deleteSubjectTarget.id,
                    force: Boolean(forceDeleteSubjectWarning),
                  })
                }
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer disabled:opacity-50"
              >
                {deleteSubjectMutation.isPending
                  ? 'Suppression...'
                  : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
