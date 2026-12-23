import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardEdit,
  Download,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ClassContextTabs } from '../../components/ui/ClassContextTabs.tsx';
import { DetailDrawer } from '../../components/ui/DetailDrawer.tsx';
import {
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { saveBinaryFile } from '../../lib/desktop.ts';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AssessmentGroupItem,
  AssessmentItem,
  AssessmentSheetResponse,
  AssessmentType,
  ClassCurriculumResponse,
  ClassItem,
  ClassTermSummaryResponse,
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

const legacyAssessmentFormSchema = z.object({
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

type LegacyAssessmentFormValues = z.infer<typeof legacyAssessmentFormSchema>;

interface SubjectSelectionDraft {
  checked: boolean;
  expanded: boolean;
  assessmentDate: string;
  maxScore: string;
  weight: string;
}

interface PendingForceAction {
  kind: 'update-group' | 'delete-group';
  message: string;
  groupId: number;
  payload?: Record<string, unknown>;
}

export function GradesPage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher =
    roleCodes.some((c) => ['ADMIN', 'PRINCIPAL'].includes(c)) ||
    (roleCodes.includes('SECRETARY') && Boolean(profile?.permissions.includes('grades:read')));

  if (!isStaffOrTeacher) {
    return (
      <AppLayout>
        <EmptyState
          title="Accès réservé au personnel"
          description="La consultation des évaluations et des moyennes est réservée à l’équipe pédagogique et administrative."
        />
      </AppLayout>
    );
  }
  return <StaffGradesView />;
}

function StaffGradesView() {
  const { profile, hasPermission } = useAuth();
  const {
    yearId: selectedYearId,
    termId: selectedTermId,
    classId: selectedClassId,
    setYearId: setSelectedYearId,
    setTermId: setSelectedTermId,
    setClassId: setSelectedClassId,
  } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledNewActionRef = useRef(false);
  const toast = useToast();
  const queryClient = useQueryClient();

  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher =
    roleCodes.some((c) => ['ADMIN', 'PRINCIPAL'].includes(c)) ||
    (roleCodes.includes('SECRETARY') && Boolean(profile?.permissions.includes('grades:read')));
  const canWrite = hasPermission('grades:write') && isStaffOrTeacher;

  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadSubjects = hasPermission('subjects:read');

  const [activeTab, setActiveTab] = useState<'assessments' | 'summary'>('assessments');
  const [selectedClassSubjectId, setSelectedClassSubjectId] = useState<number>(0);

  // Expanded assessment groups
  const [expandedGroups, setExpandedGroups] = useState<Record<number, boolean>>({});

  // Multi-subject assessment group modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<AssessmentGroupItem | null>(null);
  const [groupTermId, setGroupTermId] = useState<string>('');
  const [groupTitle, setGroupTitle] = useState('');
  const [groupType, setGroupType] = useState<AssessmentType>('EXAM');
  const [groupDate, setGroupDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [groupMaxScore, setGroupMaxScore] = useState('20');
  const [groupWeight, setGroupWeight] = useState('1');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupPublished, setGroupPublished] = useState(false);
  const [subjectDrafts, setSubjectDrafts] = useState<Record<number, SubjectSelectionDraft>>({});
  const [groupFormError, setGroupFormError] = useState<string | null>(null);

  // Delete / Force conflict confirmations
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<AssessmentGroupItem | null>(null);
  const [forceAction, setForceAction] = useState<PendingForceAction | null>(null);

  // Legacy single assessment edit/delete modals
  const [editingAssessment, setEditingAssessment] = useState<AssessmentItem | null>(null);
  const [deleteAssessmentTarget, setDeleteAssessmentTarget] = useState<AssessmentItem | null>(null);

  // Score Sheet Drawer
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

  const currentYear = years.find((y) => y.id === selectedYearId);
  const termsForYear = currentYear?.terms ?? [];

  const filteredClasses =
    selectedYearId > 0
      ? allClasses.filter((c) => c.academicYearId === selectedYearId)
      : allClasses;

  const curriculumQuery = useQuery({
    queryKey: ['class-curriculum', selectedClassId],
    queryFn: () => apiFetch<ClassCurriculumResponse>(`/subjects/classes/${selectedClassId}`),
    enabled: canReadSubjects && selectedClassId > 0,
  });

  const classSubjectsList = curriculumQuery.data?.items ?? [];
  const cohortInfo = curriculumQuery.data?.classInfo;

  useEffect(() => {
    if (
      selectedClassSubjectId !== 0 &&
      !classSubjectsList.some((cs) => cs.id === selectedClassSubjectId)
    ) {
      setSelectedClassSubjectId(0);
    }
  }, [classSubjectsList, selectedClassSubjectId]);

  const assessmentGroupsQuery = useQuery({
    queryKey: ['grades-assessment-groups', selectedClassId, selectedTermId],
    queryFn: () =>
      apiFetch<{ items: AssessmentGroupItem[] }>(
        `/grades/assessment-groups?classId=${selectedClassId}&termId=${selectedTermId}`
      ),
    enabled: selectedClassId > 0 && selectedTermId > 0,
  });

  const assessmentParams = new URLSearchParams();
  if (selectedClassId > 0) assessmentParams.set('classId', String(selectedClassId));
  if (selectedTermId > 0) assessmentParams.set('termId', String(selectedTermId));
  if (selectedClassSubjectId > 0) {
    assessmentParams.set('classSubjectId', String(selectedClassSubjectId));
  }

  const assessmentsQuery = useQuery({
    queryKey: ['grades-assessments', selectedClassId, selectedTermId, selectedClassSubjectId],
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

  const rawGroups = assessmentGroupsQuery.data?.items ?? [];

  useEffect(() => {
    if (rawGroups.length === 0) return;
    setExpandedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      rawGroups.forEach((g, idx) => {
        if (next[g.id] === undefined) {
          next[g.id] = rawGroups.length <= 3 || idx === 0;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [rawGroups]);

  const visibleGroups = useMemo(() => {
    if (selectedClassSubjectId <= 0) return rawGroups;
    return rawGroups
      .map((g) => ({
        ...g,
        memberAssessments: g.memberAssessments.filter(
          (a) => a.classSubjectId === selectedClassSubjectId
        ),
      }))
      .filter((g) => g.memberAssessments.length > 0);
  }, [rawGroups, selectedClassSubjectId]);

  const standaloneAssessments = useMemo(
    () => (assessmentsQuery.data?.items ?? []).filter((a) => a.groupId === null),
    [assessmentsQuery.data?.items]
  );

  const openCreateGroupModal = () => {
    setEditingGroup(null);
    setGroupTermId(selectedTermId > 0 ? String(selectedTermId) : '');
    setGroupTitle('');
    setGroupType('EXAM');
    setGroupDate(new Date().toISOString().slice(0, 10));
    setGroupMaxScore('20');
    setGroupWeight('1');
    setGroupDescription('');
    setGroupPublished(false);
    setGroupFormError(null);

    const drafts: Record<number, SubjectSelectionDraft> = {};
    for (const cs of classSubjectsList) {
      drafts[cs.subjectId] = {
        checked: true,
        expanded: false,
        assessmentDate: '',
        maxScore: '',
        weight: String(cs.coefficient),
      };
    }
    setSubjectDrafts(drafts);
    setGroupModalOpen(true);
  };

  useEffect(() => {
    if (searchParams.get('action') !== 'new') {
      handledNewActionRef.current = false;
      return;
    }
    if (handledNewActionRef.current) return;
    if (!canWrite) return;
    if (currentYear?.status === 'CLOSED') return;
    if (selectedClassId <= 0 || selectedTermId <= 0 || classSubjectsList.length === 0) return;
    handledNewActionRef.current = true;
    openCreateGroupModal();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('action');
    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWrite, classSubjectsList.length, currentYear?.status, searchParams, selectedClassId, selectedTermId, setSearchParams]);

  const openEditGroupModal = (group: AssessmentGroupItem) => {
    setEditingGroup(group);
    setGroupTermId(String(group.termId));
    setGroupTitle(group.title);
    setGroupType(group.assessmentType);
    setGroupDate(group.assessmentDate);
    setGroupMaxScore(String(group.maxScore));
    setGroupWeight(String(group.weight));
    setGroupDescription(group.description);
    setGroupPublished(group.isPublished);
    setGroupFormError(null);

    const existingBySubjectId = new Map<number, AssessmentItem>();
    for (const a of group.memberAssessments) {
      existingBySubjectId.set(a.subjectId, a);
    }

    const drafts: Record<number, SubjectSelectionDraft> = {};
    for (const cs of classSubjectsList) {
      const existing = existingBySubjectId.get(cs.subjectId);
      const hasDateOverride = Boolean(existing && existing.assessmentDate !== group.assessmentDate);
      const hasMaxOverride = Boolean(existing && existing.maxScore !== group.maxScore);
      const hasWeightOverride = Boolean(existing && existing.weight !== group.weight);
      drafts[cs.subjectId] = {
        checked: Boolean(existing),
        expanded: hasDateOverride || hasMaxOverride || hasWeightOverride,
        assessmentDate: hasDateOverride ? existing!.assessmentDate : '',
        maxScore: hasMaxOverride ? String(existing!.maxScore) : '',
        weight: existing ? String(existing.weight) : String(cs.coefficient),
      };
    }
    setSubjectDrafts(drafts);
    setGroupModalOpen(true);
  };

  const invalidateGradeQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['grades-assessment-groups'] });
    queryClient.invalidateQueries({ queryKey: ['grades-assessments'] });
    queryClient.invalidateQueries({ queryKey: ['grades-class-summary'] });
  };

  const saveGroupMutation = useMutation({
    mutationFn: async ({
      mode,
      groupId,
      payload,
    }: {
      mode: 'create' | 'update';
      groupId?: number;
      payload: Record<string, unknown>;
    }) => {
      if (mode === 'create') {
        return apiFetch<AssessmentGroupItem>('/grades/assessment-groups', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<AssessmentGroupItem>(
        `/grades/assessment-groups/${groupId}?classId=${selectedClassId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
    },
    onSuccess: (saved, vars) => {
      invalidateGradeQueries();
      setGroupModalOpen(false);
      setEditingGroup(null);
      setForceAction(null);
      setExpandedGroups((prev) => ({ ...prev, [saved.id]: true }));
      const syncSuffix =
        saved.cohortClassCount > 1
          ? ` (synchronisée sur ${saved.cohortClassCount} classes)`
          : '';
      toast.success(
        vars.mode === 'create'
          ? `Session d’évaluation créée${syncSuffix}.`
          : `Session d’évaluation mise à jour${syncSuffix}.`
      );
    },
    onError: (err, vars) => {
      if (err instanceof ApiClientError && err.status === 409 && vars.mode === 'update' && vars.groupId) {
        setForceAction({
          kind: 'update-group',
          message: err.message,
          groupId: vars.groupId,
          payload: vars.payload,
        });
        return;
      }
      const message =
        err instanceof ApiClientError ? err.message : 'Échec de l’enregistrement de la session.';
      setGroupFormError(message);
      toast.error(message);
    },
  });

  const toggleGroupPublishMutation = useMutation({
    mutationFn: ({ id, isPublished }: { id: number; isPublished: boolean }) =>
      apiFetch<AssessmentGroupItem>(
        `/grades/assessment-groups/${id}?classId=${selectedClassId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isPublished }),
        }
      ),
    onSuccess: (updated) => {
      invalidateGradeQueries();
      toast.success(
        updated.isPublished
          ? 'Session publiée aux élèves et parents.'
          : 'Session repassée en brouillon.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const deleteGroupMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force?: boolean }) =>
      apiFetch<void>(`/grades/assessment-groups/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      invalidateGradeQueries();
      setDeleteGroupTarget(null);
      setForceAction(null);
      toast.success('Session d’évaluation supprimée sur la cohorte.');
    },
    onError: (err, vars) => {
      setDeleteGroupTarget(null);
      if (err instanceof ApiClientError && err.status === 409 && !vars.force) {
        setForceAction({
          kind: 'delete-group',
          message: err.message,
          groupId: vars.id,
        });
        return;
      }
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const handleSubmitGroupForm = (e: React.FormEvent) => {
    e.preventDefault();
    setGroupFormError(null);

    const trimmedTitle = groupTitle.trim();
    if (trimmedTitle.length < 2) {
      setGroupFormError('L’intitulé doit contenir au moins 2 caractères.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(groupDate)) {
      setGroupFormError('Veuillez renseigner une date globale valide (AAAA-MM-JJ).');
      return;
    }
    const maxScoreNum = parseDecimalInput(groupMaxScore);
    if (Number.isNaN(maxScoreNum) || maxScoreNum < 1 || maxScoreNum > 200) {
      setGroupFormError('Le barème global doit être compris entre 1 et 200.');
      return;
    }
    const weightNum = parseDecimalInput(groupWeight);
    if (Number.isNaN(weightNum) || weightNum < 0.25 || weightNum > 10) {
      setGroupFormError('La pondération globale doit être comprise entre 0.25 et 10.');
      return;
    }

    const selectedSubjects: Array<{
      subjectId: number;
      assessmentDate?: string;
      maxScore?: number;
      weight?: number;
    }> = [];

    for (const cs of classSubjectsList) {
      const draft = subjectDrafts[cs.subjectId];
      if (!draft?.checked) continue;

      const entry: {
        subjectId: number;
        assessmentDate?: string;
        maxScore?: number;
        weight?: number;
      } = { subjectId: cs.subjectId };

      const dTrim = draft.assessmentDate.trim();
      if (dTrim) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dTrim)) {
          setGroupFormError(`Date invalide pour la matière ${cs.subjectName}.`);
          return;
        }
        entry.assessmentDate = dTrim;
      }

      const mTrim = draft.maxScore.trim();
      if (mTrim) {
        const parsed = parseDecimalInput(mTrim);
        if (Number.isNaN(parsed) || parsed < 1 || parsed > 200) {
          setGroupFormError(`Barème invalide pour ${cs.subjectName} (entre 1 et 200).`);
          return;
        }
        entry.maxScore = parsed;
      }

      const wTrim = draft.weight.trim();
      if (wTrim) {
        const parsed = parseDecimalInput(wTrim);
        if (Number.isNaN(parsed) || parsed < 0.25 || parsed > 10) {
          setGroupFormError(`Pondération invalide pour ${cs.subjectName} (entre 0.25 et 10).`);
          return;
        }
        entry.weight = parsed;
      }

      selectedSubjects.push(entry);
    }

    if (selectedSubjects.length === 0) {
      setGroupFormError('Cochez au moins une matière à évaluer dans cette session.');
      return;
    }

    if (editingGroup) {
      saveGroupMutation.mutate({
        mode: 'update',
        groupId: editingGroup.id,
        payload: {
          title: trimmedTitle,
          assessmentType: groupType,
          assessmentDate: groupDate,
          maxScore: maxScoreNum,
          weight: weightNum,
          description: groupDescription.trim(),
          isPublished: groupPublished,
          subjects: selectedSubjects,
        },
      });
    } else {
      const termNum = Number(groupTermId);
      if (!Number.isInteger(termNum) || termNum <= 0) {
        setGroupFormError('Sélectionnez une période.');
        return;
      }
      saveGroupMutation.mutate({
        mode: 'create',
        payload: {
          classId: selectedClassId,
          termId: termNum,
          title: trimmedTitle,
          assessmentType: groupType,
          assessmentDate: groupDate,
          maxScore: maxScoreNum,
          weight: weightNum,
          description: groupDescription.trim(),
          isPublished: groupPublished,
          subjects: selectedSubjects,
        },
      });
    }
  };

  // Legacy single assessment form
  const legacyForm = useForm<LegacyAssessmentFormValues>({
    resolver: zodResolver(legacyAssessmentFormSchema),
    defaultValues: {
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
    if (!editingAssessment) return;
    legacyForm.reset({
      title: editingAssessment.title,
      assessmentType: editingAssessment.assessmentType,
      assessmentDate: editingAssessment.assessmentDate,
      maxScore: String(editingAssessment.maxScore),
      weight: String(editingAssessment.weight),
      description: editingAssessment.description,
      isPublished: editingAssessment.isPublished,
    });
  }, [editingAssessment, legacyForm]);

  const updateLegacyAssessmentMutation = useMutation({
    mutationFn: (values: LegacyAssessmentFormValues) => {
      if (!editingAssessment) throw new Error('Aucune évaluation sélectionnée.');
      return apiFetch<AssessmentItem>(`/grades/assessments/${editingAssessment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: values.title.trim(),
          assessmentType: values.assessmentType,
          assessmentDate: values.assessmentDate,
          maxScore: parseDecimalInput(values.maxScore),
          weight: parseDecimalInput(values.weight),
          description: values.description.trim(),
          isPublished: values.isPublished,
        }),
      });
    },
    onSuccess: () => {
      invalidateGradeQueries();
      setEditingAssessment(null);
      toast.success('Évaluation mise à jour.');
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
      invalidateGradeQueries();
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
      invalidateGradeQueries();
      setDeleteAssessmentTarget(null);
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
      invalidateGradeQueries();
      queryClient.invalidateQueries({ queryKey: ['grades-sheet', sheetAssessmentId] });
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
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const filename = `moyennes-${data.classInfo.name}-${data.termInfo.name}.csv`.replace(
      /\s+/g,
      '_'
    );
    void saveBinaryFile(blob, filename);
  };

  const setAllSubjectsChecked = (checked: boolean) => {
    setSubjectDrafts((prev) => {
      const next: Record<number, SubjectSelectionDraft> = { ...prev };
      for (const cs of classSubjectsList) {
        const cur = next[cs.subjectId] ?? {
          checked: false,
          expanded: false,
          assessmentDate: '',
          maxScore: '',
          weight: String(cs.coefficient),
        };
        next[cs.subjectId] = { ...cur, checked };
      }
      return next;
    });
  };

  const checkedCount = classSubjectsList.filter(
    (cs) => subjectDrafts[cs.subjectId]?.checked
  ).length;
  const isClosedYear = currentYear?.status === 'CLOSED';
  const isLoadingTab1 = assessmentGroupsQuery.isLoading || assessmentsQuery.isLoading;
  const isErrorTab1 = assessmentGroupsQuery.isError || assessmentsQuery.isError;
  const hasAnyAssessment = visibleGroups.length > 0 || standaloneAssessments.length > 0;

  return (
    <AppLayout
      headerAction={
        canWrite && !isClosedYear && classSubjectsList.length > 0 && selectedTermId > 0 ? (
          <button
            type="button"
            onClick={openCreateGroupModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle évaluation
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <ClassContextTabs
          active="grades"
          classIdOverride={selectedClassId}
          yearIdOverride={selectedYearId}
          termIdOverride={selectedTermId}
          classNameLabel={cohortInfo?.name}
        />
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Évaluations, Notes & Moyennes
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Créez une session multi-matières synchronisée automatiquement par niveau et série, puis saisissez les notes par classe.
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md self-start md:self-auto overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('assessments')}
              className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'assessments'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Évaluations & Saisie
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'summary'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Synthèse & Classement
            </button>
          </div>
        </div>

        {/* Barre de sélection Année / Période / Classe / Matière */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3 sm:gap-4">
          <div className="w-full sm:w-auto">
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
                  {y.name} {y.status === 'ACTIVE' ? '(Active)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-auto">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Période
            </label>
            <select
              value={selectedTermId}
              onChange={(e) => setSelectedTermId(Number(e.target.value))}
              disabled={termsForYear.length === 0}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-800 dark:text-slate-200"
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
            </select>
          </div>

          <div className="w-full sm:w-auto col-span-2 sm:col-span-1">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Classe
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(Number(e.target.value))}
              disabled={filteredClasses.length === 0}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100 font-medium sm:min-w-[190px]"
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
            </select>
          </div>

          {activeTab === 'assessments' && (
            <div className="w-full sm:w-auto col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Filtrer par matière
              </label>
              <select
                value={selectedClassSubjectId}
                onChange={(e) => setSelectedClassSubjectId(Number(e.target.value))}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-800 dark:text-slate-200 sm:min-w-[200px]"
              >
                <option value={0}>Toutes les matières</option>
                {classSubjectsList.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    [{cs.subjectCode}] {cs.subjectName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Notice synchronisation cohorte */}
        {activeTab === 'assessments' && cohortInfo && cohortInfo.cohortClassCount > 1 && (
          <div className="rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/30 px-4 py-2.5 flex items-start gap-2.5 text-xs text-indigo-950 dark:text-indigo-200">
            <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <p>
              Synchronisation automatique active pour la cohorte{' '}
              <strong>{cohortInfo.cohortLabel}</strong> ({cohortInfo.cohortClassCount} classes :{' '}
              {cohortInfo.cohortClassNames.join(', ')}). Les sessions créées ou modifiées sont appliquées automatiquement à chaque classe ; les notes saisies restent propres à chaque classe.
            </p>
          </div>
        )}

        {/* ONGLET 1 : ÉVALUATIONS & SAISIE */}
        {activeTab === 'assessments' && (
          <div className="space-y-6">
            {isLoadingTab1 ? (
              <TableSkeleton rows={4} cols={5} />
            ) : isErrorTab1 ? (
              <ErrorBanner
                message="Impossible de charger les évaluations de cette classe."
                onRetry={() => {
                  assessmentGroupsQuery.refetch();
                  assessmentsQuery.refetch();
                }}
              />
            ) : classSubjectsList.length === 0 ? (
              <EmptyState
                title="Aucune matière configurée dans cette classe"
                description="Configurez d’abord les matières et coefficients de cette classe dans le module Matières & Programmes avant de créer des évaluations."
              />
            ) : !hasAnyAssessment ? (
              <EmptyState
                title="Aucune évaluation enregistrée sur cette période"
                description="Créez une session d’évaluation en cochant les matières concernées pour planifier et saisir les notes de la classe en une seule fois."
                action={
                  canWrite && !isClosedYear ? (
                    <button
                      type="button"
                      onClick={openCreateGroupModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Créer une évaluation
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <>
                {/* Sessions multi-matières */}
                {visibleGroups.length > 0 && (
                  <div className="space-y-4">
                    {visibleGroups.map((group) => {
                      const isExpanded = Boolean(expandedGroups[group.id]);
                      return (
                        <section
                          key={group.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden"
                        >
                          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroups((prev) => ({
                                  ...prev,
                                  [group.id]: !isExpanded,
                                }))
                              }
                              className="flex items-start gap-2.5 text-left min-w-0 cursor-pointer flex-1"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                                    {group.title}
                                  </h2>
                                  {group.isPublished ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                      Publiée
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                      Brouillon
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                                  <span className="font-sans">
                                    {ASSESSMENT_TYPE_LABELS[group.assessmentType]}
                                  </span>{' '}
                                  · {group.assessmentDate} · /{group.maxScore} · coeff.{' '}
                                  {group.weight} · {group.subjectsCount} matière(s) ·{' '}
                                  <span className="text-slate-800 dark:text-slate-200 font-medium">
                                    {group.totalGradedCount}/{group.totalExpectedCount} saisie(s)
                                  </span>
                                </p>
                                {group.cohortClassCount > 1 && (
                                  <p className="mt-0.5 text-[11px] text-indigo-700 dark:text-indigo-300">
                                    Synchronisée sur {group.cohortClassCount} classes ({group.cohortLabel})
                                  </p>
                                )}
                              </div>
                            </button>

                            {canWrite && !isClosedYear && (
                              <div className="flex items-center gap-1.5 shrink-0 pl-6 lg:pl-0">
                                <button
                                  type="button"
                                  onClick={() => openEditGroupModal(group)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleGroupPublishMutation.mutate({
                                      id: group.id,
                                      isPublished: !group.isPublished,
                                    })
                                  }
                                  title={
                                    group.isPublished
                                      ? 'Repasser toute la session en brouillon'
                                      : 'Publier toute la session'
                                  }
                                  aria-label={group.isPublished ? 'Masquer la session' : 'Publier la session'}
                                  className="p-1.5 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                >
                                  {group.isPublished ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteGroupTarget(group)}
                                  aria-label={`Supprimer la session ${group.title}`}
                                  className="p-1.5 text-red-600 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {isExpanded && (
                            <>
                              {/* Mobile rows */}
                              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                                {group.memberAssessments.map((a) => {
                                  const hasOverride =
                                    a.assessmentDate !== group.assessmentDate ||
                                    a.maxScore !== group.maxScore ||
                                    a.weight !== group.weight;
                                  return (
                                    <div key={a.id} className="p-4 flex items-start justify-between gap-3">
                                      <div className="min-w-0 space-y-1">
                                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                          <span className="font-mono text-indigo-700 dark:text-indigo-300 mr-1.5">
                                            {a.subjectCode}
                                          </span>
                                          {a.subjectName}
                                        </p>
                                        <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                          {a.assessmentDate} · /{a.maxScore} · coeff. {a.weight}
                                          {hasOverride ? ' · Ajusté' : ''}
                                        </p>
                                        <p className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                          {a.gradedCount}/{a.enrolledCount} noté(s)
                                          {a.averageOn20 !== null
                                            ? ` · Moy. ${a.averageOn20.toFixed(2)}/20`
                                            : ''}
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setSheetAssessmentId(a.id)}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md cursor-pointer shrink-0"
                                      >
                                        <ClipboardEdit className="w-3.5 h-3.5" />
                                        Notes
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Desktop table */}
                              <div className="hidden md:block overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                      <th className="py-2.5 px-5">Matière</th>
                                      <th className="py-2.5 px-4">Date</th>
                                      <th className="py-2.5 px-4">Barème / Pond.</th>
                                      <th className="py-2.5 px-4">Avancement & Moyenne</th>
                                      <th className="py-2.5 px-5 text-right">Saisie</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                                    {group.memberAssessments.map((a) => {
                                      const hasDateOverride = a.assessmentDate !== group.assessmentDate;
                                      const hasScoreOverride =
                                        a.maxScore !== group.maxScore || a.weight !== group.weight;
                                      return (
                                        <tr
                                          key={a.id}
                                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                                        >
                                          <td className="py-3 px-5">
                                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                              <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 mr-2">
                                                {a.subjectCode}
                                              </span>
                                              {a.subjectName}
                                            </p>
                                            {a.teacherFullName && (
                                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                {a.teacherFullName}
                                              </p>
                                            )}
                                          </td>
                                          <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                            {a.assessmentDate}
                                            {hasDateOverride && (
                                              <span className="ml-1.5 font-sans text-[10px] text-amber-700 dark:text-amber-400">
                                                (ajustée)
                                              </span>
                                            )}
                                          </td>
                                          <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                            /{a.maxScore} · coeff. {a.weight}
                                            {hasScoreOverride && (
                                              <span className="ml-1.5 font-sans text-[10px] text-amber-700 dark:text-amber-400">
                                                (ajusté)
                                              </span>
                                            )}
                                          </td>
                                          <td className="py-3 px-4 font-mono text-xs tabular-nums">
                                            <span className="font-medium text-slate-900 dark:text-slate-100">
                                              {a.gradedCount}/{a.enrolledCount} noté(s)
                                            </span>
                                            {a.absentCount > 0 && (
                                              <span className="text-slate-500 dark:text-slate-400">
                                                {' '}
                                                · {a.absentCount} abs.
                                              </span>
                                            )}
                                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                              {a.averageOn20 !== null
                                                ? `Moy. ${a.averageOn20.toFixed(2)} / 20`
                                                : 'Aucune note saisie'}
                                            </span>
                                          </td>
                                          <td className="py-3 px-5 text-right whitespace-nowrap">
                                            <button
                                              type="button"
                                              onClick={() => setSheetAssessmentId(a.id)}
                                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded cursor-pointer"
                                            >
                                              <ClipboardEdit className="w-3.5 h-3.5" />
                                              {canWrite && !isClosedYear ? 'Saisir notes' : 'Consulter'}
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}

                {/* Anciennes évaluations individuelles (compatibilité) */}
                {standaloneAssessments.length > 0 && (
                  <div className="space-y-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Autres évaluations individuelles
                    </h2>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                              <th className="py-3 px-5">Évaluation</th>
                              <th className="py-3 px-4">Matière</th>
                              <th className="py-3 px-4">Date</th>
                              <th className="py-3 px-4">Barème / Coeff.</th>
                              <th className="py-3 px-4">Avancement & Moy.</th>
                              <th className="py-3 px-4">Statut</th>
                              <th className="py-3 px-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                            {standaloneAssessments.map((a) => (
                              <tr
                                key={a.id}
                                className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50"
                              >
                                <td className="py-3 px-5">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {a.title}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {ASSESSMENT_TYPE_LABELS[a.assessmentType]}
                                  </p>
                                </td>
                                <td className="py-3 px-4 text-xs">
                                  <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                    {a.subjectCode}
                                  </span>{' '}
                                  <span className="text-slate-800 dark:text-slate-200">
                                    {a.subjectName}
                                  </span>
                                </td>
                                <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                  {a.assessmentDate}
                                </td>
                                <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                  /{a.maxScore} · coeff. {a.weight}
                                </td>
                                <td className="py-3 px-4 font-mono text-xs tabular-nums">
                                  <p className="text-slate-900 dark:text-slate-100 font-medium">
                                    {a.gradedCount}/{a.enrolledCount} noté(s)
                                  </p>
                                  <p className="text-slate-500 dark:text-slate-400">
                                    {a.averageOn20 !== null
                                      ? `Moy. ${a.averageOn20.toFixed(2)} / 20`
                                      : 'Aucune note'}
                                  </p>
                                </td>
                                <td className="py-3 px-4 text-xs whitespace-nowrap">
                                  {a.isPublished ? (
                                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                      Publiée
                                    </span>
                                  ) : (
                                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                                      Brouillon
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setSheetAssessmentId(a.id)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 rounded cursor-pointer"
                                    >
                                      <ClipboardEdit className="w-3.5 h-3.5" />
                                      Notes
                                    </button>
                                    {canWrite && !isClosedYear && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => setEditingAssessment(a)}
                                          aria-label={`Modifier ${a.title}`}
                                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            togglePublishMutation.mutate({
                                              id: a.id,
                                              isPublished: !a.isPublished,
                                            })
                                          }
                                          aria-label={a.isPublished ? 'Masquer' : 'Publier'}
                                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                        >
                                          {a.isPublished ? (
                                            <EyeOff className="w-3.5 h-3.5" />
                                          ) : (
                                            <Eye className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setDeleteAssessmentTarget(a)}
                                          aria-label={`Supprimer ${a.title}`}
                                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ONGLET 2 : SYNTHÈSE DES MOYENNES & CLASSEMENT */}
        {activeTab === 'summary' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
            {classSummaryQuery.isLoading ? (
              <div className="p-6">
                <TableSkeleton rows={5} cols={6} />
              </div>
            ) : classSummaryQuery.isError ? (
              <div className="p-6">
                <ErrorBanner
                  message="Impossible de calculer la synthèse des moyennes de la classe."
                  onRetry={() => classSummaryQuery.refetch()}
                />
              </div>
            ) : !classSummaryQuery.data ? null : (
              <>
                <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Tableau des moyennes · {classSummaryQuery.data.classInfo.name} (
                      {classSummaryQuery.data.termInfo.name})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.evaluatedStudentsCount} élève(s) évalué(s) sur{' '}
                      {classSummaryQuery.data.stats.studentCount}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportSummaryCsv}
                    disabled={classSummaryQuery.data.students.length === 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exporter CSV
                  </button>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/30">
                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Moyenne de la classe
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.classGeneralAverage !== null
                        ? `${classSummaryQuery.data.stats.classGeneralAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Meilleure moyenne
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.highestAverage !== null
                        ? `${classSummaryQuery.data.stats.highestAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Plus basse moyenne
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {classSummaryQuery.data.stats.lowestAverage !== null
                        ? `${classSummaryQuery.data.stats.lowestAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-4 sm:px-6 sm:py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Matières pondérées
                    </p>
                    <p className="mt-1 text-lg sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {classSummaryQuery.data.subjects.length}
                    </p>
                  </div>
                </div>

                {classSummaryQuery.data.students.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Aucun élève inscrit dans cette classe.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                          <th className="py-3 px-3 sm:px-4">Rang</th>
                          <th className="py-3 px-3 sm:px-4 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                            Élève
                          </th>
                          {classSummaryQuery.data.subjects.map((sub) => (
                            <th
                              key={sub.classSubjectId}
                              className="py-3 px-3 text-right whitespace-nowrap"
                            >
                              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                {sub.subjectCode}
                              </span>
                              <span className="block text-[10px] font-mono text-slate-400">
                                coeff. {sub.coefficient}
                              </span>
                            </th>
                          ))}
                          <th className="py-3 px-4 sm:px-6 text-right whitespace-nowrap">
                            Moy. Générale
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                        {classSummaryQuery.data.students.map((st) => (
                          <tr
                            key={st.studentId}
                            className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50"
                          >
                            <td className="py-3 px-3 sm:px-4 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                              {st.rank !== null ? `${st.rank}e` : '—'}
                            </td>
                            <td className="py-3 px-3 sm:px-4 whitespace-nowrap sticky left-0 bg-white dark:bg-slate-900 z-10 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                              <p className="font-medium text-slate-900 dark:text-slate-100 max-w-[140px] sm:max-w-none truncate">
                                {st.lastName} {st.firstName}
                              </p>
                              <p className="text-xs font-mono text-slate-400">{st.matricule}</p>
                            </td>
                            {st.subjectAverages.map((sa) => (
                              <td
                                key={sa.classSubjectId}
                                className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300"
                              >
                                {sa.averageOn20 !== null ? sa.averageOn20.toFixed(2) : '—'}
                              </td>
                            ))}
                            <td className="py-3 px-4 sm:px-6 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {st.generalAverageOn20 !== null ? (
                                <span
                                  className={
                                    st.generalAverageOn20 >= 10
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-700 dark:text-red-400'
                                  }
                                >
                                  {st.generalAverageOn20.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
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
          </div>
        )}
      </div>

      {/* Modal Session d'évaluation multi-matières */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editingGroup
                    ? 'Modifier la session d’évaluation'
                    : 'Nouvelle session d’évaluation'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Cochez les matières concernées et ajustez si besoin la date, le barème ou la pondération par matière.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGroupModalOpen(false);
                  setEditingGroup(null);
                }}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitGroupForm}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              {cohortInfo && cohortInfo.cohortClassCount > 1 && (
                <div className="rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/35 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200">
                  Cette session sera automatiquement synchronisée sur les{' '}
                  <strong>{cohortInfo.cohortClassCount} classes</strong> de la cohorte{' '}
                  <strong>{cohortInfo.cohortLabel}</strong> ({cohortInfo.cohortClassNames.join(', ')}).
                </div>
              )}

              {groupFormError && (
                <div className="rounded-md border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/45 px-3 py-2 text-xs text-red-800 dark:text-red-300">
                  {groupFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!editingGroup && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Période *
                    </label>
                    <select
                      value={groupTermId}
                      onChange={(e) => setGroupTermId(e.target.value)}
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                    >
                      {termsForYear.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={editingGroup ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Intitulé de la session *
                  </label>
                  <input
                    type="text"
                    value={groupTitle}
                    onChange={(e) => setGroupTitle(e.target.value)}
                    placeholder="ex: Examen mensuel n°1, Composition du 1er trimestre…"
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nature *
                  </label>
                  <select
                    value={groupType}
                    onChange={(e) => setGroupType(e.target.value as AssessmentType)}
                    className="w-full px-2.5 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  >
                    {Object.entries(ASSESSMENT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date globale *
                  </label>
                  <input
                    type="date"
                    value={groupDate}
                    onChange={(e) => setGroupDate(e.target.value)}
                    className="w-full px-2.5 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Barème global *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={groupMaxScore}
                    onChange={(e) => setGroupMaxScore(e.target.value)}
                    className="w-full px-2.5 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pondération *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={groupWeight}
                    onChange={(e) => setGroupWeight(e.target.value)}
                    className="w-full px-2.5 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description / consignes (optionnel)
                </label>
                <input
                  type="text"
                  value={groupDescription}
                  onChange={(e) => setGroupDescription(e.target.value)}
                  maxLength={500}
                  placeholder="ex: Épreuves sur table, calculatrice autorisée en sciences."
                  className="w-full px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                />
              </div>

              {/* Liste à cocher des matières */}
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Matières à évaluer ({checkedCount} / {classSubjectsList.length} cochée(s))
                  </p>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setAllSubjectsChecked(true)}
                      className="text-indigo-700 dark:text-indigo-300 hover:underline font-medium cursor-pointer"
                    >
                      Tout cocher
                    </button>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <button
                      type="button"
                      onClick={() => setAllSubjectsChecked(false)}
                      className="text-slate-600 dark:text-slate-400 hover:underline font-medium cursor-pointer"
                    >
                      Tout décocher
                    </button>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {classSubjectsList.map((cs) => {
                    const draft = subjectDrafts[cs.subjectId] ?? {
                      checked: false,
                      expanded: false,
                      assessmentDate: '',
                      maxScore: '',
                      weight: '',
                    };
                    const hasCustomOverride = Boolean(
                      draft.assessmentDate.trim() ||
                        draft.maxScore.trim() ||
                        (draft.weight.trim() &&
                          parseDecimalInput(draft.weight) !== cs.coefficient)
                    );

                    return (
                      <div
                        key={cs.subjectId}
                        className={`p-3 transition-colors ${
                          draft.checked
                            ? 'bg-white dark:bg-slate-900'
                            : 'bg-slate-50/70 dark:bg-slate-800/30 opacity-75'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.checked}
                              onChange={(e) =>
                                setSubjectDrafts((prev) => ({
                                  ...prev,
                                  [cs.subjectId]: {
                                    ...draft,
                                    checked: e.target.checked,
                                  },
                                }))
                              }
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 shrink-0"
                            />
                            <span className="min-w-0 truncate text-sm text-slate-900 dark:text-slate-100">
                              <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 mr-1.5">
                                {cs.subjectCode}
                              </span>
                              <span className="font-medium">{cs.subjectName}</span>
                              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                                (coeff. {cs.coefficient})
                              </span>
                            </span>
                          </label>

                          {draft.checked && (
                            <button
                              type="button"
                              onClick={() =>
                                setSubjectDrafts((prev) => ({
                                  ...prev,
                                  [cs.subjectId]: {
                                    ...draft,
                                    expanded: !draft.expanded,
                                  },
                                }))
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer shrink-0 ${
                                hasCustomOverride
                                  ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70'
                                  : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              {hasCustomOverride ? 'Personnalisé' : 'Ajuster'}
                            </button>
                          )}
                        </div>

                        {draft.checked && draft.expanded && (
                          <div className="mt-2.5 pl-6 grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                                Date ({groupDate || 'globale'})
                              </label>
                              <input
                                type="date"
                                value={draft.assessmentDate}
                                onChange={(e) =>
                                  setSubjectDrafts((prev) => ({
                                    ...prev,
                                    [cs.subjectId]: {
                                      ...draft,
                                      assessmentDate: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                                Barème (défaut /{groupMaxScore || '20'})
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={draft.maxScore}
                                onChange={(e) =>
                                  setSubjectDrafts((prev) => ({
                                    ...prev,
                                    [cs.subjectId]: {
                                      ...draft,
                                      maxScore: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={groupMaxScore || '20'}
                                className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                                Pondération (coefficient matière : {cs.coefficient})
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={draft.weight}
                                onChange={(e) =>
                                  setSubjectDrafts((prev) => ({
                                    ...prev,
                                    [cs.subjectId]: {
                                      ...draft,
                                      weight: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={String(cs.coefficient)}
                                className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={groupPublished}
                  onChange={(e) => setGroupPublished(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400"
                />
                Publier immédiatement les résultats aux élèves et parents
              </label>

              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setGroupModalOpen(false);
                    setEditingGroup(null);
                  }}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveGroupMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
                >
                  {saveGroupMutation.isPending
                    ? 'Enregistrement...'
                    : editingGroup
                      ? 'Mettre à jour la session'
                      : `Créer (${checkedCount} matière${checkedCount > 1 ? 's' : ''})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal édition d'une évaluation individuelle héritée */}
      {editingAssessment && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-slate-950/75 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Modifier l’évaluation individuelle
              </h2>
              <button
                type="button"
                onClick={() => setEditingAssessment(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={legacyForm.handleSubmit((vals) =>
                updateLegacyAssessmentMutation.mutate(vals)
              )}
              className="p-5 space-y-4 overflow-y-auto"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Intitulé *
                </label>
                <input
                  type="text"
                  {...legacyForm.register('title')}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nature
                  </label>
                  <select
                    {...legacyForm.register('assessmentType')}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  >
                    {Object.entries(ASSESSMENT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    {...legacyForm.register('assessmentDate')}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Barème
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...legacyForm.register('maxScore')}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pondération
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...legacyForm.register('weight')}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  {...legacyForm.register('isPublished')}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                />
                Publier aux élèves et parents
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingAssessment(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-md cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={updateLegacyAssessmentMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tiroir latéral : Feuille de saisie des notes */}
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
            <button
              type="button"
              onClick={() => setSheetAssessmentId(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer"
            >
              Fermer
            </button>
            {canWrite && !isClosedYear && (
              <button
                type="button"
                disabled={
                  saveScoresMutation.isPending ||
                  !sheetQuery.data ||
                  sheetQuery.data.rows.length === 0
                }
                onClick={() => saveScoresMutation.mutate()}
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-50"
              >
                {saveScoresMutation.isPending ? 'Enregistrement...' : 'Enregistrer les notes'}
              </button>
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
            <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-md bg-slate-50/50 dark:bg-slate-800/40 text-center">
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Notés</p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {sheetQuery.data.stats.gradedCount} / {sheetQuery.data.stats.enrolledCount}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Moyenne / 20</p>
                <p className="text-base font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                  {sheetQuery.data.stats.averageOn20 !== null
                    ? sheetQuery.data.stats.averageOn20.toFixed(2)
                    : '—'}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Min / Max</p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {sheetQuery.data.stats.minScore !== null
                    ? `${sheetQuery.data.stats.minScore} – ${sheetQuery.data.stats.maxScore}`
                    : '—'}
                </p>
              </div>
            </div>

            {sheetQuery.data.rows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                Aucun élève inscrit activement dans cette classe.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-md">
                {sheetQuery.data.rows.map((row) => {
                  const draft = scoreDraft[row.studentId] ?? {
                    scoreText: '',
                    isAbsent: false,
                    comment: '',
                  };
                  return (
                    <div key={row.studentId} className="p-3.5 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {row.lastName} {row.firstName}
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {row.matricule}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-2 min-h-[38px] text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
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
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400"
                            />
                            Absent
                          </label>

                          <div className="flex items-center gap-1">
                            <input
                              type="text"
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
                              className="w-20 px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-sm text-right font-mono text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                            />
                            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              /{sheetQuery.data.assessment.maxScore}
                            </span>
                          </div>
                        </div>
                      </div>

                      <input
                        type="text"
                        disabled={!canWrite || isClosedYear}
                        value={draft.comment}
                        onChange={(e) =>
                          setScoreDraft((prev) => ({
                            ...prev,
                            [row.studentId]: { ...draft, comment: e.target.value },
                          }))
                        }
                        placeholder="Observation du professeur (optionnel)"
                        className="w-full px-2.5 py-1.5 min-h-[40px] sm:min-h-0 text-xs text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-70"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DetailDrawer>

      {/* Confirmation suppression session */}
      <ConfirmModal
        open={Boolean(deleteGroupTarget)}
        title="Supprimer cette session d’évaluation ?"
        description={
          deleteGroupTarget
            ? `La session « ${deleteGroupTarget.title} » sera retirée sur toutes les classes de la cohorte ${deleteGroupTarget.cohortLabel} (${deleteGroupTarget.cohortClassCount} classe(s)).`
            : ''
        }
        confirmLabel="Supprimer la session"
        danger
        isPending={deleteGroupMutation.isPending}
        onCancel={() => setDeleteGroupTarget(null)}
        onConfirm={() => {
          if (deleteGroupTarget) {
            deleteGroupMutation.mutate({ id: deleteGroupTarget.id });
          }
        }}
      />

      {/* Confirmation suppression forcée si des notes existent */}
      <ConfirmModal
        open={Boolean(forceAction)}
        title="Des notes sont déjà enregistrées"
        description={
          forceAction
            ? `${forceAction.message} Voulez-vous tout de même continuer et supprimer définitivement les notes concernées ?`
            : ''
        }
        confirmLabel="Confirmer et supprimer les notes"
        danger
        isPending={saveGroupMutation.isPending || deleteGroupMutation.isPending}
        onCancel={() => setForceAction(null)}
        onConfirm={() => {
          if (!forceAction) return;
          if (forceAction.kind === 'delete-group') {
            deleteGroupMutation.mutate({ id: forceAction.groupId, force: true });
          } else if (forceAction.kind === 'update-group' && forceAction.payload) {
            saveGroupMutation.mutate({
              mode: 'update',
              groupId: forceAction.groupId,
              payload: { ...forceAction.payload, force: true },
            });
          }
        }}
      />

      {/* Confirmation suppression évaluation individuelle */}
      <ConfirmModal
        open={Boolean(deleteAssessmentTarget)}
        title="Supprimer cette évaluation ?"
        description={
          deleteAssessmentTarget
            ? `L’évaluation « ${deleteAssessmentTarget.title} » et toutes les notes associées seront définitivement supprimées.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        isPending={deleteAssessmentMutation.isPending}
        onCancel={() => setDeleteAssessmentTarget(null)}
        onConfirm={() => {
          if (deleteAssessmentTarget) {
            deleteAssessmentMutation.mutate(deleteAssessmentTarget.id);
          }
        }}
      />
    </AppLayout>
  );
}
