import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileDown,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { PdfPreviewModal } from '../../components/PdfPreviewModal.tsx';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type {
  ClassItem,
  ClassroomItem,
  LevelItem,
  PaginatedResponse,
  PromotionDecision,
  SubjectItem,
  TeacherItem,
} from '../../types/api.ts';

interface ExamSessionRow {
  id: number;
  academicYearId: number;
  academicYearName: string;
  termId: number | null;
  termName: string | null;
  levelId: number | null;
  levelName: string | null;
  name: string;
  examType: string;
  startDate: string;
  endDate: string;
  status: string;
  papersCount: number;
  candidatesCount: number;
  admittedCount: number;
  deliberationStatus: string | null;
  pvNumber: string | null;
}

interface ExamInvigilator {
  id: number;
  name: string;
  role: string;
  teacherId: number | null;
  userId: number | null;
}

interface ExamPaper {
  id: number;
  subjectId: number;
  subjectName: string;
  subjectCode: string;
  classroomName: string | null;
  examDate: string;
  startTime: string;
  endTime: string;
  maxScore: string;
  coefficient: string;
  invigilators: ExamInvigilator[];
}

interface ExamCandidate {
  id: number;
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  className: string;
  candidateNumber: string;
  computedAverage: number | null;
  computedRank: number | null;
  computedMention: string;
  decision: PromotionDecision;
  mention: string;
  notes: string;
}

interface ExamResultRow {
  id: number;
  paperId: number;
  candidateId: number;
  score: string | null;
  isAbsent: boolean;
  comment: string;
}

interface ExamDeliberation {
  id: number;
  deliberationDate: string;
  presidentName: string;
  secretaryName: string;
  passThreshold: string;
  pvNumber: string | null;
  status: string;
  summaryNotes: string;
}

interface SessionDetailResponse {
  session: ExamSessionRow;
  papers: ExamPaper[];
  candidates: ExamCandidate[];
  results: ExamResultRow[];
  deliberations: ExamDeliberation[];
}

const INPUT_CLS =
  'w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

const DECISION_LABELS: Record<PromotionDecision, string> = {
  ADMIS: 'Admis(e)',
  REDOUBLE: 'Redouble',
  ORIENTE: 'Orienté(e)',
  EXCLU: 'Exclu(e)',
  A_DELIBERER: 'À délibérer',
};

const DECISION_STYLES: Record<PromotionDecision, string> = {
  ADMIS: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900',
  REDOUBLE: 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900',
  ORIENTE: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900',
  EXCLU: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
  A_DELIBERER: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-900',
};

export function ExamsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { yearId, termsForYear, filteredClasses } = useWorkspace();
  const canManage = hasPermission('exams:manage');

  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'papers' | 'candidates' | 'results' | 'deliberation'>('papers');
  const [createOpen, setCreateOpen] = useState(false);
  const [paperModalOpen, setPaperModalOpen] = useState(false);
  const [invigPaperId, setInvigPaperId] = useState<number | null>(null);
  const [selectedPaperId, setSelectedPaperId] = useState<number | null>(null);
  const [pvPreviewOpen, setPvPreviewOpen] = useState(false);

  // Create session form
  const [sessionName, setSessionName] = useState('');
  const [examType, setExamType] = useState<'TRIMESTRIEL' | 'BLANC' | 'NATIONAL' | 'RATTRAPAGE' | 'INTERNE'>('TRIMESTRIEL');
  const [sessionTermId, setSessionTermId] = useState<string>('');
  const [sessionLevelId, setSessionLevelId] = useState<string>('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Paper form
  const [paperSubjectId, setPaperSubjectId] = useState<string>('');
  const [paperRoomId, setPaperRoomId] = useState<string>('');
  const [paperDate, setPaperDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paperStart, setPaperStart] = useState('08:00');
  const [paperEnd, setPaperEnd] = useState('10:00');
  const [paperMax, setPaperMax] = useState('20');
  const [paperCoeff, setPaperCoeff] = useState('1');

  // Invigilator form
  const [invigTeacherId, setInvigTeacherId] = useState<string>('');
  const [invigRole, setInvigRole] = useState<'CHIEF' | 'INVIGILATOR'>('INVIGILATOR');

  // Candidate auto-enrol class
  const [candidateClassId, setCandidateClassId] = useState<string>('');

  // Results draft scores
  const [scoreDrafts, setScoreDrafts] = useState<Record<number, { score: string; isAbsent: boolean }>>({});

  // Deliberation form
  const [delibDate, setDelibDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [delibPresident, setDelibPresident] = useState('');
  const [delibSecretary, setDelibSecretary] = useState('');
  const [delibThreshold, setDelibThreshold] = useState('10');
  const [delibNotes, setDelibNotes] = useState('');
  const [manualDecisions, setManualDecisions] = useState<Record<number, PromotionDecision>>({});

  const sessionsQuery = useQuery({
    queryKey: ['exams-sessions', yearId],
    queryFn: () =>
      apiFetch<{ items: ExamSessionRow[] }>(
        yearId ? `/exams/sessions?academicYearId=${yearId}` : '/exams/sessions',
      ),
  });

  const activeSessionId = selectedSessionId ?? sessionsQuery.data?.items[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['exam-session-detail', activeSessionId],
    queryFn: () => apiFetch<SessionDetailResponse>(`/exams/sessions/${activeSessionId}`),
    enabled: Boolean(activeSessionId),
  });

  const levelsQuery = useQuery({
    queryKey: ['levels'],
    queryFn: () => apiFetch<{ items: LevelItem[] }>('/classes/levels'),
  });

  const subjectsQuery = useQuery({
    queryKey: ['subjects-all'],
    queryFn: () => apiFetch<{ items: SubjectItem[] }>('/subjects'),
  });

  const roomsQuery = useQuery({
    queryKey: ['classrooms'],
    queryFn: () => apiFetch<{ items: ClassroomItem[] }>('/classes/classrooms'),
  });

  const teachersQuery = useQuery({
    queryKey: ['teachers-for-exams'],
    queryFn: () => apiFetch<PaginatedResponse<TeacherItem>>('/teachers?limit=200'),
  });

  const activePaper = useMemo(() => {
    const papers = detailQuery.data?.papers ?? [];
    if (!papers.length) return null;
    return papers.find((p) => p.id === selectedPaperId) ?? papers[0];
  }, [detailQuery.data?.papers, selectedPaperId]);

  const existingResultMap = useMemo(() => {
    const map = new Map<string, ExamResultRow>();
    for (const r of detailQuery.data?.results ?? []) {
      map.set(`${r.paperId}:${r.candidateId}`, r);
    }
    return map;
  }, [detailQuery.data?.results]);

  const createSession = useMutation({
    mutationFn: () =>
      apiFetch<ExamSessionRow>('/exams/sessions', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: yearId,
          termId: sessionTermId ? Number(sessionTermId) : null,
          levelId: sessionLevelId ? Number(sessionLevelId) : null,
          name: sessionName.trim(),
          examType,
          startDate,
          endDate,
        }),
      }),
    onSuccess: (created) => {
      toast.success('Session d’examen créée');
      setCreateOpen(false);
      setSessionName('');
      setSelectedSessionId(created.id);
      void queryClient.invalidateQueries({ queryKey: ['exams-sessions'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteSession = useMutation({
    mutationFn: (id: number) => apiFetch(`/exams/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Session supprimée');
      setSelectedSessionId(null);
      void queryClient.invalidateQueries({ queryKey: ['exams-sessions'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addPaper = useMutation({
    mutationFn: () =>
      apiFetch(`/exams/sessions/${activeSessionId}/papers`, {
        method: 'POST',
        body: JSON.stringify({
          subjectId: Number(paperSubjectId),
          classroomId: paperRoomId ? Number(paperRoomId) : null,
          examDate: paperDate,
          startTime: paperStart,
          endTime: paperEnd,
          maxScore: Number(paperMax) || 20,
          coefficient: Number(paperCoeff) || 1,
        }),
      }),
    onSuccess: () => {
      toast.success('Épreuve ajoutée');
      setPaperModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
      void queryClient.invalidateQueries({ queryKey: ['exams-sessions'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const assignInvigilator = useMutation({
    mutationFn: () =>
      apiFetch(`/exams/papers/${invigPaperId}/invigilators`, {
        method: 'POST',
        body: JSON.stringify({
          teacherId: Number(invigTeacherId),
          role: invigRole,
        }),
      }),
    onSuccess: () => {
      toast.success('Surveillant affecté');
      setInvigPaperId(null);
      setInvigTeacherId('');
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeInvigilator = useMutation({
    mutationFn: (id: number) => apiFetch(`/exams/invigilators/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
    },
  });

  const enrollClassCandidates = useMutation({
    mutationFn: () =>
      apiFetch<{ added: number; total: number }>(`/exams/sessions/${activeSessionId}/candidates`, {
        method: 'POST',
        body: JSON.stringify({ classId: Number(candidateClassId) }),
      }),
    onSuccess: (res) => {
      toast.success(`${res.added} candidat(s) inscrit(s)`);
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
      void queryClient.invalidateQueries({ queryKey: ['exams-sessions'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveResults = useMutation({
    mutationFn: () => {
      if (!activePaper) throw new Error('Aucune épreuve sélectionnée.');
      const candidates = detailQuery.data?.candidates ?? [];
      const entries = candidates.map((c) => {
        const draft = scoreDrafts[c.id];
        const saved = existingResultMap.get(`${activePaper.id}:${c.id}`);
        const isAbsent = draft ? draft.isAbsent : Boolean(saved?.isAbsent);
        const rawScore = draft ? draft.score : saved?.score ?? '';
        const parsed = rawScore.trim() === '' ? null : Number(rawScore);
        return {
          candidateId: c.id,
          score: isAbsent || parsed === null || Number.isNaN(parsed) ? null : parsed,
          isAbsent,
          comment: '',
        };
      });
      return apiFetch(`/exams/papers/${activePaper.id}/results`, {
        method: 'PUT',
        body: JSON.stringify({ entries }),
      });
    },
    onSuccess: () => {
      toast.success('Notes d’examen enregistrées et classées');
      setScoreDrafts({});
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const submitDeliberation = useMutation({
    mutationFn: (validateAndApply: boolean) => {
      const candidates = detailQuery.data?.candidates ?? [];
      const decisions = candidates
        .filter((c) => manualDecisions[c.id])
        .map((c) => ({ candidateId: c.id, decision: manualDecisions[c.id] }));
      return apiFetch(`/exams/sessions/${activeSessionId}/deliberations`, {
        method: 'POST',
        body: JSON.stringify({
          deliberationDate: delibDate,
          presidentName: delibPresident.trim(),
          secretaryName: delibSecretary.trim(),
          summaryNotes: delibNotes.trim(),
          passThreshold: Number(delibThreshold) || 10,
          validateAndApply,
          decisions,
        }),
      });
    },
    onSuccess: (_, validateAndApply) => {
      toast.success(
        validateAndApply
          ? 'Délibération validée et décisions synchronisées aux bulletins'
          : 'Brouillon de délibération enregistré',
      );
      setManualDecisions({});
      void queryClient.invalidateQueries({ queryKey: ['exam-session-detail', activeSessionId] });
      void queryClient.invalidateQueries({ queryKey: ['exams-sessions'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleCreateSession = (e: FormEvent) => {
    e.preventDefault();
    if (!yearId) {
      toast.error('Sélectionnez une année scolaire active.');
      return;
    }
    createSession.mutate();
  };

  return (
    <AppLayout
      headerAction={
        canManage ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle session
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Examens, Délibérations &amp; PV
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Planifiez les sessions, affectez les surveillants avec détection de conflits, saisissez les notes et éditez le procès-verbal officiel.
            </p>
          </div>
          {activeSessionId && (
            <button
              type="button"
              onClick={() => setPvPreviewOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] hover:border-indigo-400 rounded-lg cursor-pointer self-start"
            >
              <FileDown className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Aperçu &amp; PDF du PV
            </button>
          )}
        </div>

        {sessionsQuery.isLoading ? (
          <TableSkeleton rows={4} cols={4} />
        ) : sessionsQuery.error ? (
          <ErrorBanner message={(sessionsQuery.error as Error).message} />
        ) : (sessionsQuery.data?.items ?? []).length === 0 ? (
          <EmptyState
            title="Aucune session d’examen"
            description="Créez une session d’examen trimestrielle, blanche ou nationale pour organiser les épreuves et délibérations."
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                >
                  Créer une session
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sessions sidebar list */}
            <div className="lg:col-span-4 space-y-2.5">
              {(sessionsQuery.data?.items ?? []).map((s) => {
                const isSelected = s.id === activeSessionId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSessionId(s.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-400 dark:border-indigo-500/60'
                        : 'bg-white dark:bg-[#121721] border-[#E5E2D9] dark:border-[#232B3B] hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {s.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {s.examType} · {s.startDate} → {s.endDate}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded border border-[#E5E2D9] dark:border-[#252E3F] text-slate-600 dark:text-slate-300 shrink-0">
                        {s.status}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      <span>{s.papersCount} épreuve(s)</span>
                      <span>{s.candidatesCount} candidat(s)</span>
                      {s.pvNumber && <span className="font-mono text-emerald-700 dark:text-emerald-400">{s.pvNumber}</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active session workspace */}
            <div className="lg:col-span-8 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl overflow-hidden">
              {detailQuery.isLoading || !detailQuery.data ? (
                <div className="p-6"><TableSkeleton rows={4} cols={4} /></div>
              ) : (
                <>
                  <div className="p-5 border-b border-[#E5E2D9] dark:border-[#232B3B] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        {detailQuery.data.session.name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {detailQuery.data.session.academicYearName}
                        {detailQuery.data.session.termName ? ` · ${detailQuery.data.session.termName}` : ''}
                        {detailQuery.data.session.levelName ? ` · ${detailQuery.data.session.levelName}` : ''}
                      </p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => deleteSession.mutate(detailQuery.data.session.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    )}
                  </div>

                  {/* Tabs */}
                  <div className="flex border-b border-[#E5E2D9] dark:border-[#232B3B] px-5 overflow-x-auto no-scrollbar">
                    {([
                      ['papers', 'Épreuves & Surveillance'],
                      ['candidates', 'Candidats'],
                      ['results', 'Saisie des notes'],
                      ['deliberation', 'Délibération & PV'],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setActiveTab(key)}
                        className={`px-3.5 py-3 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                          activeTab === key
                            ? 'border-indigo-600 text-indigo-700 dark:text-indigo-400'
                            : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="p-5">
                    {activeTab === 'papers' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {detailQuery.data.papers.length} épreuve(s) planifiée(s)
                          </p>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setPaperModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Ajouter une épreuve
                            </button>
                          )}
                        </div>
                        {detailQuery.data.papers.length === 0 ? (
                          <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                            Aucune épreuve enregistrée pour cette session.
                          </p>
                        ) : (
                          <div className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B] border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg">
                            {detailQuery.data.papers.map((p) => (
                              <div key={p.id} className="p-4 flex flex-col gap-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                      {p.subjectName}{' '}
                                      <span className="font-mono text-xs text-slate-400">({p.subjectCode})</span>
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      {p.examDate} · {p.startTime}–{p.endTime} · Coeff {p.coefficient} · /{p.maxScore}
                                      {p.classroomName ? ` · Salle ${p.classroomName}` : ''}
                                    </p>
                                  </div>
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => setInvigPaperId(p.id)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 rounded-lg cursor-pointer"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" />
                                      Surveillant
                                    </button>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  {p.invigilators.length === 0 ? (
                                    <span className="text-xs text-amber-700 dark:text-amber-400">
                                      Aucun surveillant affecté
                                    </span>
                                  ) : (
                                    p.invigilators.map((inv) => (
                                      <span
                                        key={inv.id}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] text-slate-700 dark:text-slate-200"
                                      >
                                        <span>
                                          {inv.name} {inv.role === 'CHIEF' ? '(Chef)' : ''}
                                        </span>
                                        {canManage && (
                                          <button
                                            type="button"
                                            onClick={() => removeInvigilator.mutate(inv.id)}
                                            aria-label="Retirer ce surveillant"
                                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                          >
                                            <X className="w-3 h-3" />
                                          </button>
                                        )}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {activeTab === 'candidates' && (
                      <div className="space-y-4">
                        {canManage && (
                          <div className="flex flex-wrap items-end gap-2 p-3.5 rounded-lg bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F]">
                            <label className="flex-1 min-w-[200px] space-y-1">
                              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Inscrire toute une classe
                              </span>
                              <select
                                value={candidateClassId}
                                onChange={(e) => setCandidateClassId(e.target.value)}
                                className={INPUT_CLS}
                              >
                                <option value="">Choisir une classe…</option>
                                {filteredClasses.map((c: ClassItem) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name} ({c.enrolledCount} élèves)
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              disabled={!candidateClassId || enrollClassCandidates.isPending}
                              onClick={() => enrollClassCandidates.mutate()}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5" />
                              Inscrire la classe
                            </button>
                          </div>
                        )}
                        <div className="overflow-x-auto border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg">
                          <table className="w-full text-sm">
                            <thead className="bg-[#FAF9F5] dark:bg-[#181F2C] text-xs font-mono uppercase text-slate-500">
                              <tr>
                                <th className="text-left px-3 py-2.5">N° Candidat</th>
                                <th className="text-left px-3 py-2.5">Élève</th>
                                <th className="text-left px-3 py-2.5">Classe</th>
                                <th className="text-right px-3 py-2.5">Moy. /20</th>
                                <th className="text-right px-3 py-2.5">Rang</th>
                                <th className="text-left px-3 py-2.5">Décision</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                              {detailQuery.data.candidates.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                                    Aucun candidat inscrit.
                                  </td>
                                </tr>
                              ) : (
                                detailQuery.data.candidates.map((c) => (
                                  <tr key={c.id}>
                                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{c.candidateNumber}</td>
                                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                                      {c.lastName.toUpperCase()} {c.firstName}
                                    </td>
                                    <td className="px-3 py-2 text-xs text-slate-500">{c.className}</td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                                      {c.computedAverage !== null ? c.computedAverage.toFixed(2) : '—'}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                                      {c.computedRank ?? '—'}
                                    </td>
                                    <td className="px-3 py-2">
                                      <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${DECISION_STYLES[c.decision] ?? DECISION_STYLES.A_DELIBERER}`}>
                                        {DECISION_LABELS[c.decision] ?? c.decision}
                                      </span>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {activeTab === 'results' && (
                      <div className="space-y-4">
                        {detailQuery.data.papers.length === 0 ? (
                          <p className="text-sm text-slate-500 py-8 text-center">
                            Ajoutez d’abord une épreuve pour saisir les notes.
                          </p>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <select
                                value={activePaper?.id ?? ''}
                                onChange={(e) => {
                                  setSelectedPaperId(Number(e.target.value));
                                  setScoreDrafts({});
                                }}
                                className="px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg"
                              >
                                {detailQuery.data.papers.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.subjectName} — /{p.maxScore} (coeff {p.coefficient})
                                  </option>
                                ))}
                              </select>
                              {canManage && (
                                <button
                                  type="button"
                                  disabled={saveResults.isPending || detailQuery.data.candidates.length === 0}
                                  onClick={() => saveResults.mutate()}
                                  className="px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg cursor-pointer"
                                >
                                  {saveResults.isPending ? 'Enregistrement…' : 'Enregistrer les notes'}
                                </button>
                              )}
                            </div>
                            <div className="overflow-x-auto border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg">
                              <table className="w-full text-sm">
                                <thead className="bg-[#FAF9F5] dark:bg-[#181F2C] text-xs font-mono uppercase text-slate-500">
                                  <tr>
                                    <th className="text-left px-3 py-2">Candidat</th>
                                    <th className="text-left px-3 py-2">Classe</th>
                                    <th className="text-left px-3 py-2 w-32">Note /{activePaper?.maxScore}</th>
                                    <th className="text-center px-3 py-2 w-24">Absent</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                                  {detailQuery.data.candidates.map((c) => {
                                    const saved = activePaper ? existingResultMap.get(`${activePaper.id}:${c.id}`) : undefined;
                                    const draft = scoreDrafts[c.id] ?? {
                                      score: saved?.score ?? '',
                                      isAbsent: Boolean(saved?.isAbsent),
                                    };
                                    return (
                                      <tr key={c.id}>
                                        <td className="px-3 py-2 font-medium">
                                          {c.lastName.toUpperCase()} {c.firstName}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-slate-500">{c.className}</td>
                                        <td className="px-3 py-2">
                                          <input
                                            type="number"
                                            step="0.25"
                                            min={0}
                                            max={Number(activePaper?.maxScore) || 20}
                                            disabled={!canManage || draft.isAbsent}
                                            value={draft.isAbsent ? '' : draft.score}
                                            onChange={(e) =>
                                              setScoreDrafts((prev) => ({
                                                ...prev,
                                                [c.id]: { ...draft, score: e.target.value },
                                              }))
                                            }
                                            className="w-24 px-2 py-1 font-mono tabular-nums text-sm bg-white dark:bg-[#0B0E14] border border-[#E5E2D9] dark:border-[#252E3F] rounded"
                                          />
                                        </td>
                                        <td className="px-3 py-2 text-center">
                                          <input
                                            type="checkbox"
                                            disabled={!canManage}
                                            checked={draft.isAbsent}
                                            onChange={(e) =>
                                              setScoreDrafts((prev) => ({
                                                ...prev,
                                                [c.id]: { score: '', isAbsent: e.target.checked },
                                              }))
                                            }
                                          />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {activeTab === 'deliberation' && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Date du jury</span>
                            <input type="date" value={delibDate} onChange={(e) => setDelibDate(e.target.value)} className={INPUT_CLS} />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Président(e)</span>
                            <input type="text" value={delibPresident} onChange={(e) => setDelibPresident(e.target.value)} placeholder="Nom du président" className={INPUT_CLS} />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Secrétaire</span>
                            <input type="text" value={delibSecretary} onChange={(e) => setDelibSecretary(e.target.value)} placeholder="Nom du secrétaire" className={INPUT_CLS} />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Seuil d’admission /20</span>
                            <input type="number" step="0.25" min={0} max={20} value={delibThreshold} onChange={(e) => setDelibThreshold(e.target.value)} className={`${INPUT_CLS} font-mono tabular-nums`} />
                          </label>
                        </div>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Observations du procès-verbal</span>
                          <textarea rows={2} value={delibNotes} onChange={(e) => setDelibNotes(e.target.value)} className={INPUT_CLS} placeholder="Remarques générales du jury..." />
                        </label>

                        <div className="overflow-x-auto border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg">
                          <table className="w-full text-sm">
                            <thead className="bg-[#FAF9F5] dark:bg-[#181F2C] text-xs font-mono uppercase text-slate-500">
                              <tr>
                                <th className="text-left px-3 py-2">Rang</th>
                                <th className="text-left px-3 py-2">Candidat</th>
                                <th className="text-right px-3 py-2">Moy. /20</th>
                                <th className="text-left px-3 py-2">Mention</th>
                                <th className="text-left px-3 py-2">Décision</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                              {[...detailQuery.data.candidates]
                                .sort((a, b) => (a.computedRank ?? 9999) - (b.computedRank ?? 9999))
                                .map((c) => {
                                  const autoDec: PromotionDecision =
                                    c.computedAverage === null
                                      ? 'A_DELIBERER'
                                      : c.computedAverage >= (Number(delibThreshold) || 10)
                                        ? 'ADMIS'
                                        : 'REDOUBLE';
                                  const currentDec = manualDecisions[c.id] ?? c.decision ?? autoDec;
                                  return (
                                    <tr key={c.id}>
                                      <td className="px-3 py-2 font-mono tabular-nums">{c.computedRank ?? '—'}</td>
                                      <td className="px-3 py-2 font-medium">{c.lastName.toUpperCase()} {c.firstName}</td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                                        {c.computedAverage !== null ? c.computedAverage.toFixed(2) : '—'}
                                      </td>
                                      <td className="px-3 py-2 text-xs text-slate-500">{c.computedMention || '—'}</td>
                                      <td className="px-3 py-2">
                                        <select
                                          disabled={!canManage}
                                          value={currentDec}
                                          onChange={(e) =>
                                            setManualDecisions((prev) => ({
                                              ...prev,
                                              [c.id]: e.target.value as PromotionDecision,
                                            }))
                                          }
                                          className="px-2 py-1 text-xs bg-white dark:bg-[#0B0E14] border border-[#E5E2D9] dark:border-[#252E3F] rounded"
                                        >
                                          {Object.entries(DECISION_LABELS).map(([k, lbl]) => (
                                            <option key={k} value={k}>{lbl}</option>
                                          ))}
                                        </select>
                                      </td>
                                    </tr>
                                  );
                                })}
                            </tbody>
                          </table>
                        </div>

                        {canManage && (
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => submitDeliberation.mutate(false)}
                              className="px-3.5 py-2 text-xs font-semibold border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C] cursor-pointer"
                            >
                              Enregistrer le brouillon
                            </button>
                            <button
                              type="button"
                              onClick={() => submitDeliberation.mutate(true)}
                              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                            >
                              Valider &amp; synchroniser aux bulletins
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create session modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <form
            onSubmit={handleCreateSession}
            className="w-full max-w-md bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 space-y-4 animate-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Nouvelle session d’examen</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Intitulé *</span>
              <input required value={sessionName} onChange={(e) => setSessionName(e.target.value)} placeholder="Ex. Examen blanc Bac S 2025" className={INPUT_CLS} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Type</span>
                <select value={examType} onChange={(e) => setExamType(e.target.value as typeof examType)} className={INPUT_CLS}>
                  <option value="TRIMESTRIEL">Trimestriel</option>
                  <option value="BLANC">Examen blanc</option>
                  <option value="NATIONAL">National</option>
                  <option value="RATTRAPAGE">Rattrapage</option>
                  <option value="INTERNE">Interne</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Période liée</span>
                <select value={sessionTermId} onChange={(e) => setSessionTermId(e.target.value)} className={INPUT_CLS}>
                  <option value="">Aucune</option>
                  {termsForYear.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Niveau (optionnel)</span>
              <select value={sessionLevelId} onChange={(e) => setSessionLevelId(e.target.value)} className={INPUT_CLS}>
                <option value="">Tous les niveaux</option>
                {(levelsQuery.data?.items ?? []).map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Début *</span>
                <input required type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Fin *</span>
                <input required type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="px-3.5 py-2 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer">
                Annuler
              </button>
              <button type="submit" disabled={createSession.isPending} className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer">
                Créer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add paper modal */}
      {paperModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addPaper.mutate();
            }}
            className="w-full max-w-md bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 space-y-4 animate-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Ajouter une épreuve</h3>
              <button type="button" onClick={() => setPaperModalOpen(false)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Matière *</span>
              <select required value={paperSubjectId} onChange={(e) => setPaperSubjectId(e.target.value)} className={INPUT_CLS}>
                <option value="">Choisir…</option>
                {(subjectsQuery.data?.items ?? []).map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Salle</span>
              <select value={paperRoomId} onChange={(e) => setPaperRoomId(e.target.value)} className={INPUT_CLS}>
                <option value="">Non définie</option>
                {(roomsQuery.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>{r.name} ({r.capacity} places)</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Date</span>
                <input required type="date" value={paperDate} onChange={(e) => setPaperDate(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Début</span>
                <input required type="time" value={paperStart} onChange={(e) => setPaperStart(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Fin</span>
                <input required type="time" value={paperEnd} onChange={(e) => setPaperEnd(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Barème</span>
                <input type="number" min={5} max={100} value={paperMax} onChange={(e) => setPaperMax(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Coefficient</span>
                <input type="number" step="0.5" min={0.5} max={20} value={paperCoeff} onChange={(e) => setPaperCoeff(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPaperModalOpen(false)} className="px-3.5 py-2 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer">Annuler</button>
              <button type="submit" disabled={addPaper.isPending} className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer">Ajouter</button>
            </div>
          </form>
        </div>
      )}

      {/* Assign invigilator modal */}
      {invigPaperId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              assignInvigilator.mutate();
            }}
            className="w-full max-w-sm bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 space-y-4 animate-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Affecter un surveillant</h3>
              <button type="button" onClick={() => setInvigPaperId(null)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Enseignant *</span>
              <select required value={invigTeacherId} onChange={(e) => setInvigTeacherId(e.target.value)} className={INPUT_CLS}>
                <option value="">Sélectionner…</option>
                {(teachersQuery.data?.items ?? []).map((t) => (
                  <option key={t.id} value={t.id}>{t.lastName} {t.firstName}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Rôle</span>
              <select value={invigRole} onChange={(e) => setInvigRole(e.target.value as 'CHIEF' | 'INVIGILATOR')} className={INPUT_CLS}>
                <option value="INVIGILATOR">Surveillant</option>
                <option value="CHIEF">Chef de salle</option>
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setInvigPaperId(null)} className="px-3.5 py-2 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer">Annuler</button>
              <button type="submit" disabled={assignInvigilator.isPending} className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer">Affecter</button>
            </div>
          </form>
        </div>
      )}

      {pvPreviewOpen && activeSessionId && (
        <PdfPreviewModal
          open={pvPreviewOpen}
          onClose={() => setPvPreviewOpen(false)}
          title={`Procès-verbal — ${detailQuery.data?.session.name ?? 'Examen'}`}
          endpointPath={`/exams/sessions/${activeSessionId}/pv/pdf`}
          filename={`PV-Examen-${activeSessionId}.pdf`}
        />
      )}
    </AppLayout>
  );
}
