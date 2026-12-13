import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  CheckCircle2,
  ClipboardEdit,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Plus,
  Trash2,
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
  CardHeader,
  CardTitle,
  ConfirmModal,
  DataTable,
  DetailDrawer,
  EmptyState,
  ErrorBanner,
  FormField,
  FormSection,
  Input,
  Modal,
  Select,
  TableSkeleton,
  Textarea,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { saveBinaryFile } from '../../lib/tauri.ts';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AssessmentItem,
  AssessmentSheetResponse,
  AssessmentType,
  ClassCurriculumResponse,
  ClassItem,
  ClassTermSummaryResponse,
  MyGradesSummaryResponse,
  PaginatedResponse,
} from '../../types/api.ts';

const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  QUIZ: 'Interrogation',
  TEST: 'Devoir surveillé',
  EXAM: 'Examen / Composition',
  ORAL: 'Évaluation orale',
  PRACTICAL: 'Travaux pratiques',
};

const parseDecimalInput = (raw: string): number => {
  const num = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(num) ? num : Number.NaN;
};

const assessmentFormSchema = z.object({
  classSubjectId: z.string().min(1, 'Sélectionnez une matière.'),
  termId: z.string().min(1, 'Sélectionnez une période.'),
  title: z
    .string()
    .trim()
    .min(2, 'Minimum 2 caractères.')
    .max(120, 'Maximum 120 caractères.'),
  assessmentType: z.enum(['QUIZ', 'TEST', 'EXAM', 'ORAL', 'PRACTICAL']),
  assessmentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format AAAA-MM-JJ requis.'),
  maxScore: z.string().refine((v) => {
    const n = parseDecimalInput(v);
    return !Number.isNaN(n) && n >= 1 && n <= 200;
  }, 'Barème entre 1 et 200.'),
  weight: z.string().refine((v) => {
    const n = parseDecimalInput(v);
    return !Number.isNaN(n) && n >= 0.25 && n <= 10;
  }, 'Coefficient entre 0.25 et 10.'),
  description: z.string().max(500, '500 caractères maximum.'),
  isPublished: z.boolean(),
});

type AssessmentFormValues = z.infer<typeof assessmentFormSchema>;

export function GradesPage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher =
    roleCodes.some((c) => ['ADMIN', 'PRINCIPAL', 'TEACHER'].includes(c)) ||
    (roleCodes.includes('SECRETARY') && Boolean(profile?.permissions.includes('grades:read')));

  if (!isStaffOrTeacher) {
    return <StudentParentGradesView />;
  }
  return <StaffGradesView />;
}

function StaffGradesView() {
  const { profile, hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher =
    roleCodes.some((c) => ['ADMIN', 'PRINCIPAL', 'TEACHER'].includes(c)) ||
    (roleCodes.includes('SECRETARY') && Boolean(profile?.permissions.includes('grades:read')));
  const canWrite = hasPermission('grades:write') && isStaffOrTeacher;

  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadSubjects = hasPermission('subjects:read');

  const [activeTab, setActiveTab] = useState<'assessments' | 'summary'>('assessments');
  const [selectedYearId, setSelectedYearId] = useState<number>(0);
  const [selectedTermId, setSelectedTermId] = useState<number>(0);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [selectedClassSubjectId, setSelectedClassSubjectId] = useState<number>(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState<AssessmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssessmentItem | null>(null);

  const [sheetAssessmentId, setSheetAssessmentId] = useState<number | null>(null);
  const [scoreDraft, setScoreDraft] = useState<
    Record<number, { scoreText: string; isAbsent: boolean; comment: string }>
  >({});

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const classesQuery = useQuery({
    queryKey: ['classes', 'grades-module'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
  });

  const years = yearsQuery.data?.items ?? [];
  const allClasses = (classesQuery.data?.items ?? []).filter((c) => !c.isArchived);

  useEffect(() => {
    if (selectedYearId === 0 && years.length > 0) {
      const active = years.find((y) => y.status === 'ACTIVE') ?? years[0];
      setSelectedYearId(active.id);
    }
  }, [years, selectedYearId]);

  const currentYear = years.find((y) => y.id === selectedYearId);
  const termsForYear = currentYear?.terms ?? [];

  useEffect(() => {
    if (termsForYear.length === 0) {
      if (selectedTermId !== 0) setSelectedTermId(0);
      return;
    }
    if (!termsForYear.some((t) => t.id === selectedTermId)) {
      const curr = termsForYear.find((t) => t.isCurrent) ?? termsForYear[0];
      setSelectedTermId(curr.id);
    }
  }, [termsForYear, selectedTermId]);

  const filteredClasses =
    selectedYearId > 0
      ? allClasses.filter((c) => c.academicYearId === selectedYearId)
      : allClasses;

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
    enabled: canReadSubjects && selectedClassId > 0,
  });

  const classSubjectsList = curriculumQuery.data?.items ?? [];

  useEffect(() => {
    if (
      selectedClassSubjectId !== 0 &&
      !classSubjectsList.some((cs) => cs.id === selectedClassSubjectId)
    ) {
      setSelectedClassSubjectId(0);
    }
  }, [classSubjectsList, selectedClassSubjectId]);

  const assessmentParams = new URLSearchParams();
  if (selectedClassId > 0) assessmentParams.set('classId', String(selectedClassId));
  if (selectedTermId > 0) assessmentParams.set('termId', String(selectedTermId));
  if (selectedClassSubjectId > 0) {
    assessmentParams.set('classSubjectId', String(selectedClassSubjectId));
  }

  const assessmentsQuery = useQuery({
    queryKey: [
      'grades-assessments',
      selectedClassId,
      selectedTermId,
      selectedClassSubjectId,
    ],
    queryFn: () =>
      apiFetch<{ items: AssessmentItem[] }>(
        `/grades/assessments${assessmentParams.toString() ? `?${assessmentParams.toString()}` : ''}`
      ),
    enabled: selectedClassId > 0 && selectedTermId > 0,
  });

  const classSummaryQuery = useQuery({
    queryKey: ['grades-class-summary', selectedClassId, selectedTermId],
    queryFn: () =>
      apiFetch<ClassTermSummaryResponse>(
        `/grades/class-summary?classId=${selectedClassId}&termId=${selectedTermId}`
      ),
    enabled: activeTab === 'summary' && selectedClassId > 0 && selectedTermId > 0,
  });

  const sheetQuery = useQuery({
    queryKey: ['grades-sheet', sheetAssessmentId],
    queryFn: () =>
      apiFetch<AssessmentSheetResponse>(`/grades/assessments/${sheetAssessmentId}/sheet`),
    enabled: sheetAssessmentId !== null,
  });

  useEffect(() => {
    if (!sheetQuery.data) return;
    const draft: Record<number, { scoreText: string; isAbsent: boolean; comment: string }> = {};
    for (const row of sheetQuery.data.rows) {
      draft[row.studentId] = {
        scoreText: row.score !== null ? String(row.score) : '',
        isAbsent: row.isAbsent,
        comment: row.comment,
      };
    }
    setScoreDraft(draft);
  }, [sheetQuery.data]);

  const assessmentForm = useForm<AssessmentFormValues>({
    resolver: zodResolver(assessmentFormSchema),
    defaultValues: {
      classSubjectId: '',
      termId: '',
      title: '',
      assessmentType: 'TEST',
      assessmentDate: new Date().toISOString().slice(0, 10),
      maxScore: '20',
      weight: '1',
      description: '',
      isPublished: false,
    },
  });

  useEffect(() => {
    if (!modalOpen) return;
    if (editingAssessment) {
      assessmentForm.reset({
        classSubjectId: String(editingAssessment.classSubjectId),
        termId: String(editingAssessment.termId),
        title: editingAssessment.title,
        assessmentType: editingAssessment.assessmentType,
        assessmentDate: editingAssessment.assessmentDate,
        maxScore: String(editingAssessment.maxScore),
        weight: String(editingAssessment.weight),
        description: editingAssessment.description,
        isPublished: editingAssessment.isPublished,
      });
    } else {
      const defaultCs =
        selectedClassSubjectId > 0
          ? String(selectedClassSubjectId)
          : classSubjectsList[0]
            ? String(classSubjectsList[0].id)
            : '';
      assessmentForm.reset({
        classSubjectId: defaultCs,
        termId: selectedTermId > 0 ? String(selectedTermId) : '',
        title: '',
        assessmentType: 'TEST',
        assessmentDate: new Date().toISOString().slice(0, 10),
        maxScore: '20',
        weight: '1',
        description: '',
        isPublished: false,
      });
    }
  }, [
    modalOpen,
    editingAssessment,
    selectedClassSubjectId,
    selectedTermId,
    classSubjectsList,
    assessmentForm,
  ]);

  const saveAssessmentMutation = useMutation({
    mutationFn: (values: AssessmentFormValues) => {
      const maxScore = parseDecimalInput(values.maxScore);
      const weight = parseDecimalInput(values.weight);

      if (editingAssessment) {
        return apiFetch<AssessmentItem>(`/grades/assessments/${editingAssessment.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: values.title.trim(),
            assessmentType: values.assessmentType,
            assessmentDate: values.assessmentDate,
            maxScore,
            weight,
            description: values.description.trim(),
            isPublished: values.isPublished,
          }),
        });
      }

      return apiFetch<AssessmentItem>('/grades/assessments', {
        method: 'POST',
        body: JSON.stringify({
          classSubjectId: Number(values.classSubjectId),
          termId: Number(values.termId),
          title: values.title.trim(),
          assessmentType: values.assessmentType,
          assessmentDate: values.assessmentDate,
          maxScore,
          weight,
          description: values.description.trim(),
          isPublished: values.isPublished,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      queryClient.invalidateQueries({ queryKey: ['grades-class-summary'] });
      setModalOpen(false);
      setEditingAssessment(null);
      toast.success(editingAssessment ? 'Évaluation mise à jour.' : 'Évaluation créée.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de l’enregistrement.');
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: ({ id, isPublished }: { id: number; isPublished: boolean }) =>
      apiFetch<AssessmentItem>(`/grades/assessments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished }),
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      toast.success(
        updated.isPublished
          ? 'Notes publiées aux élèves et parents.'
          : 'Évaluation repassée en brouillon.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const deleteAssessmentMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/grades/assessments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      queryClient.invalidateQueries({ queryKey: ['grades-class-summary'] });
      setDeleteTarget(null);
      toast.success('Évaluation supprimée.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const saveScoresMutation = useMutation({
    mutationFn: () => {
      if (!sheetQuery.data) throw new Error('Feuille introuvable.');
      const maxScore = sheetQuery.data.assessment.maxScore;
      const entries = sheetQuery.data.rows.map((row) => {
        const d = scoreDraft[row.studentId] ?? {
          scoreText: '',
          isAbsent: false,
          comment: '',
        };
        if (d.isAbsent) {
          return {
            studentId: row.studentId,
            score: null,
            isAbsent: true,
            comment: d.comment.trim(),
          };
        }
        const trimmed = d.scoreText.trim();
        if (trimmed === '') {
          return {
            studentId: row.studentId,
            score: null,
            isAbsent: false,
            comment: d.comment.trim(),
          };
        }
        const parsed = parseDecimalInput(trimmed);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > maxScore) {
          throw new Error(
            `Note invalide pour ${row.lastName} ${row.firstName} (doit être comprise entre 0 et ${maxScore}).`
          );
        }
        return {
          studentId: row.studentId,
          score: parsed,
          isAbsent: false,
          comment: d.comment.trim(),
        };
      });

      return apiFetch<{ savedCount: number }>(
        `/grades/assessments/${sheetQuery.data.assessment.id}/scores`,
        {
          method: 'PUT',
          body: JSON.stringify({ entries }),
        }
      );
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
      queryClient.invalidateQueries({ queryKey: ['grades-sheet', sheetAssessmentId] });
      queryClient.invalidateQueries({ queryKey: ['grades-class-summary'] });
      setSheetAssessmentId(null);
      toast.success(`${res.savedCount} ligne(s) de notes enregistrée(s).`);
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erreur lors de l’enregistrement des notes.'
      );
    },
  });

  const handleExportSummaryCsv = () => {
    const data = classSummaryQuery.data;
    if (!data) return;
    const headers = [
      'Rang',
      'Matricule',
      'Nom',
      'Prénom',
      ...data.subjects.map((s) => `${s.subjectCode} (coeff ${s.coefficient})`),
      'Moyenne Générale (/20)',
    ];
    const rows = data.students.map((st) => [
      st.rank ?? '',
      st.matricule,
      st.lastName,
      st.firstName,
      ...st.subjectAverages.map((sa) => (sa.averageOn20 !== null ? String(sa.averageOn20) : '')),
      st.generalAverageOn20 !== null ? String(st.generalAverageOn20) : '',
    ]);
    const csv = [headers, ...rows]
      .map((line) =>
        line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const filename = `moyennes-${data.classInfo.name}-${data.termInfo.name}.csv`.replace(
      /\s+/g,
      '_'
    );
    void saveBinaryFile(blob, filename);
  };

  const assessmentsList = assessmentsQuery.data?.items ?? [];
  const isClosedYear = currentYear?.status === 'CLOSED';

  const assessmentColumns: DataTableColumn<AssessmentItem>[] = [
    {
      key: 'title',
      header: 'Évaluation',
      sortValue: (a) => a.title,
      render: (a) => (
        <div>
          <p className="font-semibold text-[var(--ui-text)]">{a.title}</p>
          <p className="text-xs text-[var(--ui-text-secondary)]">
            {ASSESSMENT_TYPE_LABELS[a.assessmentType]}
            {a.teacherFullName ? ` · ${a.teacherFullName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'Matière',
      sortValue: (a) => a.subjectName,
      render: (a) => (
        <div className="flex items-center gap-2 text-xs">
          <Badge variant="primary" className="font-mono">
            {a.subjectCode}
          </Badge>
          <span className="text-[var(--ui-text)]">{a.subjectName}</span>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      sortValue: (a) => a.assessmentDate,
      render: (a) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums whitespace-nowrap">
          {a.assessmentDate}
        </span>
      ),
    },
    {
      key: 'scale',
      header: 'Barème / Coeff.',
      sortValue: (a) => a.maxScore,
      render: (a) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums whitespace-nowrap">
          /{a.maxScore} · coeff. {a.weight}
        </span>
      ),
    },
    {
      key: 'progress',
      header: 'Avancement & Moy.',
      sortValue: (a) => a.averageOn20 ?? -1,
      render: (a) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="text-[var(--ui-text)] font-medium">
            {a.gradedCount} / {a.enrolledCount} noté(s)
            {a.absentCount > 0 ? ` · ${a.absentCount} abs.` : ''}
          </p>
          <p className="text-[var(--ui-text-secondary)]">
            {a.averageOn20 !== null
              ? `Moy. ${a.averageOn20.toFixed(2)} / 20`
              : 'Aucune note saisie'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Publication',
      sortValue: (a) => (a.isPublished ? 1 : 0),
      render: (a) =>
        a.isPublished ? (
          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
            Publiée
          </Badge>
        ) : (
          <Badge variant="neutral">Brouillon</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (a) => (
        <div
          className="inline-flex items-center gap-1.5 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="xs"
            variant="secondary"
            leftIcon={<ClipboardEdit className="w-3.5 h-3.5" />}
            onClick={() => setSheetAssessmentId(a.id)}
          >
            {canWrite && !isClosedYear ? 'Saisir notes' : 'Consulter'}
          </Button>
          {canWrite && !isClosedYear && (
            <>
              <Button
                size="xs"
                variant="ghost"
                title={
                  a.isPublished
                    ? 'Repasser en brouillon'
                    : 'Publier aux élèves & parents'
                }
                aria-label={a.isPublished ? 'Masquer' : 'Publier'}
                onClick={() =>
                  togglePublishMutation.mutate({
                    id: a.id,
                    isPublished: !a.isPublished,
                  })
                }
              >
                {a.isPublished ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                aria-label={`Supprimer ${a.title}`}
                onClick={() => setDeleteTarget(a)}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
        <button
          type="button"
          onClick={() => setActiveTab('assessments')}
          className={`px-3 py-1.5 text-xs font-medium rounded-[calc(var(--radius-md)-2px)] transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'assessments'
              ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
              : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
          }`}
        >
          Évaluations & Saisie
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          className={`px-3 py-1.5 text-xs font-medium rounded-[calc(var(--radius-md)-2px)] transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'summary'
              ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
              : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
          }`}
        >
          Synthèse & Classement
        </button>
      </div>

      {canWrite && !isClosedYear && classSubjectsList.length > 0 && selectedTermId > 0 && (
        <Button
          size="sm"
          variant="primary"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setEditingAssessment(null);
            setModalOpen(true);
          }}
        >
          Nouvelle évaluation
        </Button>
      )}
    </div>
  );

  return (
    <AppLayout
      title="Évaluations, Notes & Moyennes"
      subtitle="Planifiez vos contrôles, saisissez les notes par classe et suivez les moyennes pondérées et classements par trimestre."
      actions={headerActions}
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <FormField label="Année scolaire" htmlFor="grades-year">
                <Select
                  id="grades-year"
                  controlSize="sm"
                  value={selectedYearId}
                  onChange={(e) => setSelectedYearId(Number(e.target.value))}
                >
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name} {y.status === 'ACTIVE' ? '(Active)' : ''}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Période" htmlFor="grades-term">
                <Select
                  id="grades-term"
                  controlSize="sm"
                  value={selectedTermId}
                  onChange={(e) => setSelectedTermId(Number(e.target.value))}
                  disabled={termsForYear.length === 0}
                >
                  {termsForYear.length === 0 ? (
                    <option value={0}>Aucune période</option>
                  ) : (
                    termsForYear.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isCurrent ? '(En cours)' : ''}
                      </option>
                    ))
                  )}
                </Select>
              </FormField>

              <FormField label="Classe" htmlFor="grades-class">
                <Select
                  id="grades-class"
                  controlSize="sm"
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(Number(e.target.value))}
                  disabled={filteredClasses.length === 0}
                >
                  {filteredClasses.length === 0 ? (
                    <option value={0}>Aucune classe</option>
                  ) : (
                    filteredClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — {c.levelName}
                      </option>
                    ))
                  )}
                </Select>
              </FormField>

              {activeTab === 'assessments' && (
                <FormField label="Matière" htmlFor="grades-subject">
                  <Select
                    id="grades-subject"
                    controlSize="sm"
                    value={selectedClassSubjectId}
                    onChange={(e) => setSelectedClassSubjectId(Number(e.target.value))}
                  >
                    <option value={0}>Toutes les matières</option>
                    {classSubjectsList.map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        [{cs.subjectCode}] {cs.subjectName}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}
            </div>
          </CardContent>
        </Card>

        {activeTab === 'assessments' && (
          <div>
            {assessmentsQuery.isError ? (
              <ErrorBanner
                message="Impossible de charger les évaluations de cette classe."
                onRetry={() => assessmentsQuery.refetch()}
              />
            ) : !assessmentsQuery.isLoading && classSubjectsList.length === 0 ? (
              <EmptyState
                title="Aucune matière configurée dans cette classe"
                description="Configurez d’abord les matières et coefficients de cette classe dans le module Matières & Programmes avant de créer des évaluations."
              />
            ) : (
              <DataTable
                rows={assessmentsList}
                columns={assessmentColumns}
                getRowKey={(a) => a.id}
                isLoading={assessmentsQuery.isLoading}
                skeletonRows={5}
                onRowClick={(a) => setSheetAssessmentId(a.id)}
                emptyTitle="Aucune évaluation enregistrée sur cette période"
                emptyDescription="Créez un devoir surveillé, une interrogation ou un examen pour saisir les notes des élèves et publier les résultats."
                emptyAction={
                  canWrite && !isClosedYear && classSubjectsList.length > 0 ? (
                    <Button
                      size="sm"
                      leftIcon={<Plus className="w-4 h-4" />}
                      onClick={() => {
                        setEditingAssessment(null);
                        setModalOpen(true);
                      }}
                    >
                      Créer une évaluation
                    </Button>
                  ) : undefined
                }
                renderMobileCard={(a) => (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--ui-text)] truncate">{a.title}</p>
                        <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">
                          <span className="font-mono font-semibold text-[var(--ui-accent)]">
                            {a.subjectCode}
                          </span>{' '}
                          · {ASSESSMENT_TYPE_LABELS[a.assessmentType]}
                        </p>
                      </div>
                      {a.isPublished ? (
                        <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                          Publiée
                        </Badge>
                      ) : (
                        <Badge variant="neutral">Brouillon</Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[var(--ui-text-secondary)]">
                      <span>{a.assessmentDate}</span>
                      <span>
                        /{a.maxScore} · coeff. {a.weight}
                      </span>
                      <span className="text-[var(--ui-text)] font-medium">
                        {a.gradedCount}/{a.enrolledCount} noté(s)
                      </span>
                      {a.averageOn20 !== null && (
                        <span className="text-[var(--ui-accent)] font-semibold">
                          Moy. {a.averageOn20.toFixed(2)}/20
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<ClipboardEdit className="w-3.5 h-3.5" />}
                        onClick={() => setSheetAssessmentId(a.id)}
                      >
                        {canWrite && !isClosedYear ? 'Saisir notes' : 'Consulter'}
                      </Button>

                      {canWrite && !isClosedYear && (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={a.isPublished ? 'Masquer' : 'Publier'}
                            onClick={() =>
                              togglePublishMutation.mutate({
                                id: a.id,
                                isPublished: !a.isPublished,
                              })
                            }
                          >
                            {a.isPublished ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 dark:text-red-400"
                            aria-label={`Supprimer ${a.title}`}
                            onClick={() => setDeleteTarget(a)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              />
            )}
          </div>
        )}

        {activeTab === 'summary' && (
          <Card>
            {classSummaryQuery.isLoading ? (
              <CardContent className="p-6">
                <TableSkeleton rows={5} cols={6} />
              </CardContent>
            ) : classSummaryQuery.isError ? (
              <CardContent className="p-6">
                <ErrorBanner
                  message="Impossible de calculer la synthèse des moyennes de la classe."
                  onRetry={() => classSummaryQuery.refetch()}
                />
              </CardContent>
            ) : !classSummaryQuery.data ? null : (
              <>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle>
                      Tableau des moyennes · {classSummaryQuery.data.classInfo.name} (
                      {classSummaryQuery.data.termInfo.name})
                    </CardTitle>
                    <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.evaluatedStudentsCount} élève(s) évalué(s) sur{' '}
                      {classSummaryQuery.data.stats.studentCount}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={handleExportSummaryCsv}
                    disabled={classSummaryQuery.data.students.length === 0}
                  >
                    Exporter CSV
                  </Button>
                </CardHeader>

                <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--ui-border)] border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]">
                  <div className="p-4 sm:px-5">
                    <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                      Moyenne de la classe
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-[var(--ui-accent)] font-mono tabular-nums">
                      {classSummaryQuery.data.stats.classGeneralAverage !== null
                        ? `${classSummaryQuery.data.stats.classGeneralAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-5">
                    <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                      Meilleure moyenne
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.highestAverage !== null
                        ? `${classSummaryQuery.data.stats.highestAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-5">
                    <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                      Plus basse moyenne
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                      {classSummaryQuery.data.stats.lowestAverage !== null
                        ? `${classSummaryQuery.data.stats.lowestAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-5">
                    <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                      Matières pondérées
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                      {classSummaryQuery.data.subjects.length}
                    </p>
                  </div>
                </div>

                {classSummaryQuery.data.students.length === 0 ? (
                  <CardContent className="p-8 text-center text-sm text-[var(--ui-text-secondary)]">
                    Aucun élève inscrit dans cette classe.
                  </CardContent>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)] text-xs font-semibold text-[var(--ui-text-secondary)]">
                          <th className="py-3 px-4">Rang</th>
                          <th className="py-3 px-4 sticky left-0 bg-[var(--ui-surface-subtle)] z-10 shadow-[1px_0_0_var(--ui-border)]">
                            Élève
                          </th>
                          {classSummaryQuery.data.subjects.map((sub) => (
                            <th
                              key={sub.classSubjectId}
                              className="py-3 px-3 text-right whitespace-nowrap"
                            >
                              <span className="font-mono font-semibold text-[var(--ui-text)]">
                                {sub.subjectCode}
                              </span>
                              <span className="block text-[10px] font-mono text-[var(--ui-text-secondary)]">
                                coeff. {sub.coefficient}
                              </span>
                            </th>
                          ))}
                          <th className="py-3 px-5 text-right whitespace-nowrap">Moy. Générale</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ui-border-subtle)] text-sm">
                        {classSummaryQuery.data.students.map((st) => (
                          <tr
                            key={st.studentId}
                            className="hover:bg-[var(--ui-surface-subtle)]/60 transition-colors"
                          >
                            <td className="py-3 px-4 font-mono text-xs font-semibold text-[var(--ui-text-secondary)] tabular-nums">
                              {st.rank !== null ? `${st.rank}e` : '—'}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap sticky left-0 bg-[var(--ui-surface)] z-10 shadow-[1px_0_0_var(--ui-border)]">
                              <p className="font-medium text-[var(--ui-text)] max-w-[140px] sm:max-w-none truncate">
                                {st.lastName} {st.firstName}
                              </p>
                              <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                                {st.matricule}
                              </p>
                            </td>
                            {st.subjectAverages.map((sa) => (
                              <td
                                key={sa.classSubjectId}
                                className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[var(--ui-text-secondary)]"
                              >
                                {sa.averageOn20 !== null ? sa.averageOn20.toFixed(2) : '—'}
                              </td>
                            ))}
                            <td className="py-3 px-5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {st.generalAverageOn20 !== null ? (
                                <span
                                  className={
                                    st.generalAverageOn20 >= 10
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  {st.generalAverageOn20.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-[var(--ui-text-secondary)]">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </Card>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingAssessment(null);
        }}
        title={editingAssessment ? 'Modifier l’évaluation' : 'Nouvelle évaluation'}
        subtitle="Définissez le barème, le coefficient et la visibilité pour les familles."
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setModalOpen(false);
                setEditingAssessment(null);
              }}
            >
              Annuler
            </Button>
            <Button
              type="submit"
              form="assessment-form"
              loading={saveAssessmentMutation.isPending}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="assessment-form"
          onSubmit={assessmentForm.handleSubmit((vals) => saveAssessmentMutation.mutate(vals))}
          className="space-y-5"
        >
          {!editingAssessment && (
            <FormSection title="Rattachement pédagogique">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Matière"
                  htmlFor="assess-subject"
                  required
                  error={assessmentForm.formState.errors.classSubjectId?.message}
                >
                  <Select id="assess-subject" {...assessmentForm.register('classSubjectId')}>
                    {classSubjectsList.map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        [{cs.subjectCode}] {cs.subjectName}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  label="Période"
                  htmlFor="assess-term"
                  required
                  error={assessmentForm.formState.errors.termId?.message}
                >
                  <Select id="assess-term" {...assessmentForm.register('termId')}>
                    {termsForYear.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>
            </FormSection>
          )}

          <FormSection title="Détails de l’évaluation">
            <FormField
              label="Intitulé de l’évaluation"
              htmlFor="assess-title"
              required
              error={assessmentForm.formState.errors.title?.message}
            >
              <Input
                id="assess-title"
                placeholder="ex: Devoir surveillé n°1 — Algèbre linéaire"
                hasError={Boolean(assessmentForm.formState.errors.title)}
                {...assessmentForm.register('title')}
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Nature" htmlFor="assess-type" required>
                <Select id="assess-type" {...assessmentForm.register('assessmentType')}>
                  {Object.entries(ASSESSMENT_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label="Date"
                htmlFor="assess-date"
                required
                error={assessmentForm.formState.errors.assessmentDate?.message}
              >
                <Input
                  id="assess-date"
                  type="date"
                  className="font-mono"
                  hasError={Boolean(assessmentForm.formState.errors.assessmentDate)}
                  {...assessmentForm.register('assessmentDate')}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Note maximale (barème)"
                htmlFor="assess-max"
                required
                error={assessmentForm.formState.errors.maxScore?.message}
              >
                <Input
                  id="assess-max"
                  inputMode="decimal"
                  className="font-mono"
                  hasError={Boolean(assessmentForm.formState.errors.maxScore)}
                  {...assessmentForm.register('maxScore')}
                />
              </FormField>

              <FormField
                label="Pondération dans la matière"
                htmlFor="assess-weight"
                required
                error={assessmentForm.formState.errors.weight?.message}
              >
                <Input
                  id="assess-weight"
                  inputMode="decimal"
                  className="font-mono"
                  hasError={Boolean(assessmentForm.formState.errors.weight)}
                  {...assessmentForm.register('weight')}
                />
              </FormField>
            </div>

            <FormField
              label="Consignes / Description"
              htmlFor="assess-desc"
              error={assessmentForm.formState.errors.description?.message}
            >
              <Textarea
                id="assess-desc"
                rows={2}
                placeholder="Programme révisé, matériel autorisé (optionnel)..."
                {...assessmentForm.register('description')}
              />
            </FormField>

            <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ui-text)] cursor-pointer pt-1">
              <input
                type="checkbox"
                {...assessmentForm.register('isPublished')}
                className="w-4 h-4 rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
              />
              Publier immédiatement les résultats aux élèves et parents
            </label>
          </FormSection>
        </form>
      </Modal>

      <DetailDrawer
        open={sheetAssessmentId !== null}
        onClose={() => setSheetAssessmentId(null)}
        title={sheetQuery.data?.assessment.title ?? 'Feuille de notes'}
        subtitle={
          sheetQuery.data
            ? `${sheetQuery.data.assessment.className} · ${sheetQuery.data.assessment.subjectName} · Barème /${sheetQuery.data.assessment.maxScore}`
            : 'Chargement...'
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setSheetAssessmentId(null)}>
              Fermer
            </Button>
            {canWrite && !isClosedYear && (
              <Button
                loading={saveScoresMutation.isPending}
                disabled={!sheetQuery.data || sheetQuery.data.rows.length === 0}
                onClick={() => saveScoresMutation.mutate()}
              >
                Enregistrer les notes
              </Button>
            )}
          </>
        }
      >
        {sheetQuery.isLoading ? (
          <TableSkeleton rows={6} cols={3} />
        ) : sheetQuery.isError || !sheetQuery.data ? (
          <ErrorBanner message="Impossible de charger la feuille de saisie." />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 divide-x divide-[var(--ui-border)] border border-[var(--ui-border)] rounded-[var(--radius-md)] bg-[var(--ui-surface-subtle)] text-center">
              <div className="p-3">
                <p className="text-[11px] text-[var(--ui-text-secondary)]">Notés</p>
                <p className="text-base font-bold text-[var(--ui-text)] font-mono tabular-nums">
                  {sheetQuery.data.stats.gradedCount} / {sheetQuery.data.stats.enrolledCount}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-[var(--ui-text-secondary)]">Moyenne / 20</p>
                <p className="text-base font-bold text-[var(--ui-accent)] font-mono tabular-nums">
                  {sheetQuery.data.stats.averageOn20 !== null
                    ? sheetQuery.data.stats.averageOn20.toFixed(2)
                    : '—'}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-[var(--ui-text-secondary)]">Min / Max</p>
                <p className="text-base font-bold text-[var(--ui-text)] font-mono tabular-nums">
                  {sheetQuery.data.stats.minScore !== null
                    ? `${sheetQuery.data.stats.minScore} – ${sheetQuery.data.stats.maxScore}`
                    : '—'}
                </p>
              </div>
            </div>

            {sheetQuery.data.rows.length === 0 ? (
              <p className="text-sm text-[var(--ui-text-secondary)] text-center py-8">
                Aucun élève inscrit activement dans cette classe.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
                {sheetQuery.data.rows.map((row) => {
                  const draft = scoreDraft[row.studentId] ?? {
                    scoreText: '',
                    isAbsent: false,
                    comment: '',
                  };
                  return (
                    <div key={row.studentId} className="p-3.5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[var(--ui-text)]">
                            {row.lastName} {row.firstName}
                          </p>
                          <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                            {row.matricule}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-2 text-xs text-[var(--ui-text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!canWrite || isClosedYear}
                              checked={draft.isAbsent}
                              onChange={(e) =>
                                setScoreDraft((prev) => ({
                                  ...prev,
                                  [row.studentId]: {
                                    ...draft,
                                    isAbsent: e.target.checked,
                                    scoreText: e.target.checked ? '' : draft.scoreText,
                                  },
                                }))
                              }
                              className="w-4 h-4 rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
                            />
                            Absent
                          </label>

                          <div className="flex items-center gap-1.5">
                            <Input
                              controlSize="sm"
                              inputMode="decimal"
                              disabled={!canWrite || isClosedYear || draft.isAbsent}
                              value={draft.isAbsent ? '' : draft.scoreText}
                              onChange={(e) =>
                                setScoreDraft((prev) => ({
                                  ...prev,
                                  [row.studentId]: { ...draft, scoreText: e.target.value },
                                }))
                              }
                              placeholder="—"
                              className="w-20 text-right font-mono"
                            />
                            <span className="text-xs font-mono text-[var(--ui-text-secondary)]">
                              /{sheetQuery.data.assessment.maxScore}
                            </span>
                          </div>
                        </div>
                      </div>

                      <Input
                        controlSize="sm"
                        disabled={!canWrite || isClosedYear}
                        value={draft.comment}
                        onChange={(e) =>
                          setScoreDraft((prev) => ({
                            ...prev,
                            [row.studentId]: { ...draft, comment: e.target.value },
                          }))
                        }
                        placeholder="Observation du professeur (optionnel)"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DetailDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer cette évaluation ?"
        description={
          deleteTarget
            ? `L’évaluation « ${deleteTarget.title} » et toutes les notes associées seront définitivement supprimées.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        isPending={deleteAssessmentMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteAssessmentMutation.mutate(deleteTarget.id);
          }
        }}
      />
    </AppLayout>
  );
}

function StudentParentGradesView() {
  const [studentId, setStudentId] = useState<number | undefined>(undefined);
  const [termId, setTermId] = useState<number | undefined>(undefined);

  const params = new URLSearchParams();
  if (studentId) params.set('studentId', String(studentId));
  if (termId) params.set('termId', String(termId));

  const query = useQuery({
    queryKey: ['my-grades-summary', studentId, termId],
    queryFn: () =>
      apiFetch<MyGradesSummaryResponse>(
        `/grades/my-summary${params.toString() ? `?${params.toString()}` : ''}`
      ),
  });

  const data = query.data;

  const selectors =
    data && data.students.length > 0 ? (
      <div className="flex flex-wrap items-center gap-2.5">
        {data.students.length > 1 && (
          <Select
            controlSize="sm"
            value={data.selectedStudentId ?? ''}
            onChange={(e) => setStudentId(Number(e.target.value))}
          >
            {data.students.map((st) => (
              <option key={st.id} value={st.id}>
                {st.firstName} {st.lastName} ({st.className ?? 'Sans classe'})
              </option>
            ))}
          </Select>
        )}

        {data.terms.length > 0 && (
          <Select
            controlSize="sm"
            value={data.selectedTermId ?? ''}
            onChange={(e) => setTermId(Number(e.target.value))}
          >
            {data.terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        )}
      </div>
    ) : undefined;

  return (
    <AppLayout
      title="Relevé de notes & Moyennes"
      subtitle="Consultez les évaluations publiées, vos moyennes par matière et votre moyenne générale."
      actions={selectors}
    >
      {query.isLoading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : query.isError ? (
        <ErrorBanner
          message="Impossible de charger vos résultats scolaires."
          onRetry={() => query.refetch()}
        />
      ) : !data || data.students.length === 0 ? (
        <EmptyState
          title="Aucun dossier élève rattaché"
          description="Votre compte utilisateur n’est pas encore associé à une fiche élève inscrite."
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--ui-accent-soft)] text-[var(--ui-accent)] flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                    Moyenne générale pondérée
                  </p>
                  <p className="text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                    {data.generalAverageOn20 !== null
                      ? `${data.generalAverageOn20.toFixed(2)} / 20`
                      : 'En attente de notes publiées'}
                  </p>
                </div>
              </div>
              <Badge variant="neutral" className="font-mono tabular-nums self-start sm:self-center">
                {data.subjects.length} matière(s) au programme
              </Badge>
            </CardContent>
          </Card>

          {data.subjects.length === 0 ? (
            <EmptyState
              title="Aucune note publiée sur cette période"
              description="Les résultats apparaîtront ici dès que les enseignants auront publié les évaluations."
            />
          ) : (
            <Card>
              <div className="divide-y divide-[var(--ui-border-subtle)]">
                {data.subjects.map((sub) => (
                  <div key={sub.classSubjectId} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="primary" className="font-mono">
                          {sub.subjectCode}
                        </Badge>
                        <span className="text-sm font-semibold text-[var(--ui-text)]">
                          {sub.subjectName}
                        </span>
                        <span className="text-xs text-[var(--ui-text-secondary)]">
                          · Coeff. {sub.coefficient}
                          {sub.teacherFullName ? ` · ${sub.teacherFullName}` : ''}
                        </span>
                      </div>
                      <span className="font-mono text-sm font-bold text-[var(--ui-text)] tabular-nums">
                        {sub.averageOn20 !== null ? `${sub.averageOn20.toFixed(2)} / 20` : '—'}
                      </span>
                    </div>

                    {sub.grades.length > 0 ? (
                      <ul className="divide-y divide-[var(--ui-border-subtle)] border-t border-[var(--ui-border-subtle)] pt-2">
                        {sub.grades.map((g) => (
                          <li
                            key={g.assessmentId}
                            className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <FileCheck2 className="w-3.5 h-3.5 text-[var(--ui-text-secondary)] shrink-0" />
                              <span className="font-medium text-[var(--ui-text)]">{g.title}</span>
                              <span className="text-[var(--ui-text-secondary)] font-mono tabular-nums">
                                {g.assessmentDate}
                              </span>
                            </div>
                            <div className="font-mono tabular-nums text-[var(--ui-text)]">
                              {g.isAbsent ? (
                                <Badge variant="danger">Absent</Badge>
                              ) : g.score !== null ? (
                                <span>
                                  <strong>{g.score}</strong> / {g.maxScore}
                                </span>
                              ) : (
                                '—'
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[var(--ui-text-secondary)]">
                        Aucune évaluation publiée dans cette matière.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </AppLayout>
  );
}
