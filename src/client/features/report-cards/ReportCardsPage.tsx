import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { AcademiaLogo } from '../../components/brand/AcademiaLogo.tsx';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { PdfPreviewModal } from '../../components/PdfPreviewModal.tsx';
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
import { initBackendBaseUrl, isDesktop, saveBinaryFile } from '../../lib/desktop.ts';
import { apiFetch, apiUrl, ApiClientError, getAccessToken } from '../../services/apiClient.ts';
import { sanitizeImageSrc } from '../../utils/safeUrl.ts';
import type {
  AcademicYearItem,
  ClassItem,
  ClassReportCardsResponse,
  PaginatedResponse,
  ReportCardDetail,
  ReportCardVerificationResult,
  SchoolSettings,
} from '../../types/api.ts';
import { ProgressionChart } from './ProgressionChart.tsx';

const HONOR_MENTIONS = [
  '',
  'Félicitations du conseil',
  'Tableau d’honneur',
  'Encouragements',
  'Mise en garde travail',
  'Mise en garde comportement',
] as const;

function getStudentInitials(firstName: string, lastName: string): string {
  const f = firstName.trim().charAt(0).toUpperCase();
  const l = lastName.trim().charAt(0).toUpperCase();
  return `${f}${l}` || 'EL';
}

async function downloadReportCardFile(
  cardId: number,
  format: 'pdf' | 'docx',
  fallbackFilename: string
): Promise<void> {
  if (isDesktop()) {
    await initBackendBaseUrl();
  }
  const token = await getAccessToken();
  if (!token) throw new Error('Session expirée.');
  const res = await fetch(apiUrl(`/report-cards/${cardId}/${format}`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(
      format === 'docx'
        ? 'Impossible de générer le document Word.'
        : 'Impossible de générer le document PDF.'
    );
  }
  const blob = await res.blob();
  await saveBinaryFile(blob, fallbackFilename);
}

async function downloadClassReportCardsPdf(
  classId: number,
  termId: number,
  fallbackFilename: string
): Promise<void> {
  if (isDesktop()) {
    await initBackendBaseUrl();
  }
  const token = await getAccessToken();
  if (!token) throw new Error('Session expirée.');
  const res = await fetch(
    apiUrl(`/report-cards/class/pdf?classId=${classId}&termId=${termId}`),
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    throw new Error('Impossible de générer le PDF groupé de la classe.');
  }
  const blob = await res.blob();
  await saveBinaryFile(blob, fallbackFilename);
}

export function ReportCardsPage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaff = roleCodes.some((c) =>
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'SUPERVISOR'].includes(c)
  );

  if (!isStaff) {
    return (
      <AppLayout>
        <EmptyState
          title="Accès réservé au personnel"
          description="La gestion et la consultation des bulletins scolaires sont réservées à l’équipe pédagogique et administrative."
        />
      </AppLayout>
    );
  }
  return <StaffReportCardsView />;
}

function StaffReportCardsView() {
  const { hasPermission, school } = useAuth();
  const {
    yearId: selectedYearId,
    termId: selectedTermId,
    classId: selectedClassId,
    setYearId: setSelectedYearId,
    setTermId: setSelectedTermId,
    setClassId: setSelectedClassId,
  } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canManage = hasPermission('report_cards:manage');
  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadSettings = hasPermission('settings:read');

  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [deleteCardTarget, setDeleteCardTarget] = useState<{
    id: number;
    studentName: string;
    termName: string;
  } | null>(null);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    title: string;
    endpointPath: string;
    filename: string;
  } | null>(null);

  // Drawer editable state
  const [honorMention, setHonorMention] = useState('');
  const [councilRemark, setCouncilRemark] = useState('');
  const [subjectRemarksDraft, setSubjectRemarksDraft] = useState<Record<number, string>>({});

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const classesQuery = useQuery({
    queryKey: ['classes', 'report-cards-module'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
  });

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SchoolSettings>('/settings'),
    enabled: canReadSettings,
    staleTime: 60_000,
  });

  const headerSchoolName =
    settingsQuery.data?.schoolName?.trim() || school?.name?.trim() || 'Académia';
  const headerAddress = settingsQuery.data?.address?.trim() ?? school?.address?.trim() ?? '';
  const headerPhone = settingsQuery.data?.phone?.trim() ?? school?.phone?.trim() ?? '';
  const headerEmail = settingsQuery.data?.email?.trim() ?? school?.email?.trim() ?? '';
  const headerLogoSrc = sanitizeImageSrc(school?.appIconUrl);

  const years = yearsQuery.data?.items ?? [];
  const allClasses = (classesQuery.data?.items ?? []).filter((c) => !c.isArchived);

  const currentYear = years.find((y) => y.id === selectedYearId);
  const termsForYear = currentYear?.terms ?? [];

  const filteredClasses =
    selectedYearId > 0
      ? allClasses.filter((c) => c.academicYearId === selectedYearId)
      : allClasses;

  const classCardsQuery = useQuery({
    queryKey: ['report-cards-class', selectedClassId, selectedTermId],
    queryFn: () =>
      apiFetch<ClassReportCardsResponse>(
        `/report-cards/class?classId=${selectedClassId}&termId=${selectedTermId}`
      ),
    enabled: selectedClassId > 0 && selectedTermId > 0,
  });

  const detailQuery = useQuery({
    queryKey: ['report-card-detail', selectedCardId],
    queryFn: () => apiFetch<ReportCardDetail>(`/report-cards/${selectedCardId}`),
    enabled: selectedCardId !== null,
  });

  useEffect(() => {
    if (!detailQuery.data) return;
    setHonorMention(detailQuery.data.honorMention);
    setCouncilRemark(detailQuery.data.councilRemark);
    const map: Record<number, string> = {};
    for (const s of detailQuery.data.subjects) {
      map[s.classSubjectId] = s.teacherRemark;
    }
    setSubjectRemarksDraft(map);
  }, [detailQuery.data]);

  const generateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        createdCount: number;
        updatedCount: number;
        skippedValidatedCount: number;
      }>('/report-cards/generate', {
        method: 'POST',
        body: JSON.stringify({ classId: selectedClassId, termId: selectedTermId }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail'] });
      toast.success(
        `${res.createdCount} bulletin(s) généré(s), ${res.updatedCount} actualisé(s)${
          res.skippedValidatedCount > 0
            ? ` (${res.skippedValidatedCount} validé(s) conservé(s))`
            : ''
        }.`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la génération.');
    },
  });

  const validateAllMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ validatedCount: number }>('/report-cards/class/validate-all', {
        method: 'POST',
        body: JSON.stringify({ classId: selectedClassId, termId: selectedTermId }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail'] });
      toast.success(`${res.validatedCount} bulletin(s) validé(s) et verrouillé(s).`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Validation impossible.');
    },
  });

  const saveDetailMutation = useMutation({
    mutationFn: () => {
      if (!detailQuery.data) throw new Error('Bulletin introuvable.');
      const payload: {
        honorMention?: string;
        councilRemark?: string;
        subjectRemarks: Array<{ classSubjectId: number; teacherRemark: string }>;
      } = {
        subjectRemarks: detailQuery.data.subjects.map((s) => ({
          classSubjectId: s.classSubjectId,
          teacherRemark: subjectRemarksDraft[s.classSubjectId] ?? '',
        })),
      };
      if (canManage) {
        payload.honorMention = honorMention;
        payload.councilRemark = councilRemark;
      }
      return apiFetch<ReportCardDetail>(`/report-cards/${detailQuery.data.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail', selectedCardId] });
      toast.success('Appréciations enregistrées.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Enregistrement refusé.');
    },
  });

  const statusToggleMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'validate' | 'reopen' }) =>
      apiFetch<ReportCardDetail>(`/report-cards/${id}/${action}`, {
        method: 'POST',
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['report-card-detail', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail', updated.id] });
      toast.success(
        updated.status === 'VALIDATED'
          ? 'Bulletin validé et verrouillé pour l’export officiel.'
          : 'Bulletin repassé en brouillon.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Action impossible.');
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/report-cards/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail'] });
      queryClient.invalidateQueries({ queryKey: ['my-report-cards'] });
      if (selectedCardId === id) setSelectedCardId(null);
      setDeleteCardTarget(null);
      toast.success('Bulletin supprimé.');
    },
    onError: (err) => {
      setDeleteCardTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const handleDownloadFile = async (
    cardId: number,
    format: 'pdf' | 'docx',
    matricule: string,
    termName: string
  ) => {
    setDownloadingKey(`${cardId}-${format}`);
    try {
      await downloadReportCardFile(
        cardId,
        format,
        `bulletin-${matricule}-${termName}.${format}`.replace(/\s+/g, '_')
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : `Téléchargement ${format.toUpperCase()} impossible.`
      );
    } finally {
      setDownloadingKey(null);
    }
  };

  const data = classCardsQuery.data;
  const isClosedYear = currentYear?.status === 'CLOSED';
  const detail = detailQuery.data;

  const handleDownloadClassPdf = async () => {
    if (!data || selectedClassId <= 0 || selectedTermId <= 0) return;
    setDownloadingKey('class-batch-pdf');
    try {
      const suffix = data.termInfo.isFinalTerm ? 'bilan-annuel-A4' : '2parA4';
      await downloadClassReportCardsPdf(
        selectedClassId,
        selectedTermId,
        `bulletins-${data.classInfo.name}-${data.termInfo.name}-${suffix}.pdf`.replace(/\s+/g, '_')
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export groupé impossible.');
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <AppLayout
      headerAction={
        canManage && !isClosedYear && selectedClassId > 0 && selectedTermId > 0 ? (
          <button
            type="button"
            disabled={generateMutation.isPending}
            onClick={() => generateMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${generateMutation.isPending ? 'animate-spin' : ''}`}
            />
            Générer / Actualiser les bulletins
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <ClassContextTabs
          active="report-cards"
          classIdOverride={selectedClassId}
          yearIdOverride={selectedYearId}
          termIdOverride={selectedTermId}
        />
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Bulletins scolaires · Format demi-A4 & bilan annuel
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Classement calculé par niveau et série, export A4 paysage (2 bulletins côte à côte ou bilan annuel complet en dernière période) et courbe de progression.
          </p>
        </div>

        {/* Sélecteurs Année / Période / Classe */}
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-wrap items-end gap-3 sm:gap-4 w-full min-w-0">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Année scolaire
              </label>
              <select
                value={selectedYearId}
                onChange={(e) => setSelectedYearId(Number(e.target.value))}
                className="w-full lg:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-800 dark:text-slate-200"
              >
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name} {y.status === 'ACTIVE' ? '(Active)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Période
              </label>
              <select
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(Number(e.target.value))}
                disabled={termsForYear.length === 0}
                className="w-full lg:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-800 dark:text-slate-200"
              >
                {termsForYear.length === 0 ? (
                  <option value={0}>Aucune période</option>
                ) : (
                  termsForYear.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Classe
              </label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(Number(e.target.value))}
                disabled={filteredClasses.length === 0}
                className="w-full lg:w-auto px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100 font-medium lg:min-w-[200px]"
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
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVerifyModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer min-w-0 max-w-full flex-1 basis-[180px] whitespace-normal text-center leading-tight"
            >
              <QrCode className="w-3.5 h-3.5" />
              Vérifier un code
            </button>
            {data && data.items.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const suffix = data.termInfo.isFinalTerm ? 'bilan-annuel-A4' : '2parA4';
                    setPreviewState({
                      title: `Impression bulletins · ${data.classInfo.name} (${data.termInfo.name})`,
                      endpointPath: `/report-cards/class/pdf?classId=${selectedClassId}&termId=${selectedTermId}`,
                      filename: `bulletins-${data.classInfo.name}-${data.termInfo.name}-${suffix}.pdf`.replace(
                        /\s+/g,
                        '_'
                      ),
                    });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer min-w-0 max-w-full flex-1 basis-[180px] whitespace-normal text-center leading-tight"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer la classe
                </button>
                <button
                  type="button"
                  disabled={downloadingKey === 'class-batch-pdf'}
                  onClick={handleDownloadClassPdf}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md cursor-pointer min-w-0 max-w-full flex-1 basis-[180px] whitespace-normal text-center leading-tight disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  {data.termInfo.isFinalTerm
                    ? 'Exporter classe PDF (bilan A4)'
                    : 'Exporter classe PDF (2 / A4)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewState({
                      title: `Impression A4 2 par page · ${data.classInfo.name} (${data.termInfo.name})`,
                      endpointPath: `/report-cards/class/pdf-2up?classId=${selectedClassId}&termId=${selectedTermId}`,
                      filename: `bulletins-2up-${data.classInfo.name}-${data.termInfo.name}.pdf`.replace(
                        /\s+/g,
                        '_'
                      ),
                    });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-400 rounded-md cursor-pointer min-w-0 max-w-full flex-1 basis-[180px] whitespace-normal text-center leading-tight"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF 2 / A4 (en-tête centré)
                </button>
              </>
            )}
            {canManage && !isClosedYear && data && data.stats.draftCount > 0 && (
              <button
                type="button"
                disabled={validateAllMutation.isPending}
                onClick={() => validateAllMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 rounded-md cursor-pointer min-w-0 max-w-full flex-1 basis-[180px] whitespace-normal text-center leading-tight"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Valider les {data.stats.draftCount} brouillon(s)
              </button>
            )}
          </div>
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <span>
              Cohorte : <strong className="text-slate-900 dark:text-slate-100">{data.classInfo.cohortLabel}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {data.classInfo.cohortTotalStudents} élève(s) sur {data.classInfo.cohortClassCount} classe(s)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {data.termInfo.isFinalTerm
                ? 'Dernière période : 1 feuille A4 paysage par élève (résultats finaux + bilan annuel)'
                : 'Impression A4 paysage : 2 bulletins côte à côte'}
            </span>
          </div>
        )}

        {/* Corps principal */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
          {classCardsQuery.isLoading ? (
            <div className="p-6">
              <TableSkeleton rows={5} cols={6} />
            </div>
          ) : classCardsQuery.isError ? (
            <div className="p-6">
              <ErrorBanner
                message="Impossible de charger les bulletins de cette classe."
                onRetry={() => classCardsQuery.refetch()}
              />
            </div>
          ) : !data || data.items.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-7 h-7 text-slate-400 mx-auto" />
              <h2 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Aucun bulletin généré pour cette classe et période
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Générez les bulletins pour calculer automatiquement les moyennes pondérées, le classement et le relevé d’assiduité de chaque élève.
              </p>
              {canManage && !isClosedYear && selectedClassId > 0 && selectedTermId > 0 && (
                <button
                  type="button"
                  disabled={generateMutation.isPending}
                  onClick={() => generateMutation.mutate()}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Générer les bulletins maintenant
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/30">
                <div className="p-4 sm:px-6 sm:py-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Bulletins générés</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                    {data.stats.totalCards}
                  </p>
                </div>
                <div className="p-4 sm:px-6 sm:py-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Validés / Publiés</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                    {data.stats.validatedCount}
                  </p>
                </div>
                <div className="p-4 sm:px-6 sm:py-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">En brouillon</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                    {data.stats.draftCount}
                  </p>
                </div>
                <div className="p-4 sm:px-6 sm:py-4">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Moyenne {data.classInfo.cohortLabel}
                  </p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                    {(data.stats.cohortAverage ?? data.stats.classAverage) !== null
                      ? `${(data.stats.cohortAverage ?? data.stats.classAverage)!.toFixed(2)} / 20`
                      : '—'}
                  </p>
                </div>
              </div>

              {/* Mobile report cards list */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map((card) => (
                  <div key={card.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {card.studentLastName} {card.studentFirstName}
                        </p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {card.studentMatricule}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        {card.generalAverage !== null ? (
                          <p
                            className={`text-sm font-bold ${
                              card.generalAverage >= 10
                                ? 'text-slate-900 dark:text-slate-100'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {card.generalAverage.toFixed(2)} / 20
                          </p>
                        ) : (
                          <p className="text-sm text-slate-400">—</p>
                        )}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {card.rank !== null ? `${card.rank}e / ${card.totalStudents}` : 'Non classé'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        {card.absencesCount} abs. · {card.latesCount} ret.
                        {card.honorMention ? (
                          <span className="font-sans text-slate-700 dark:text-slate-300">
                            {' '}
                            · {card.honorMention}
                          </span>
                        ) : null}
                      </div>
                      <div>
                        {card.status === 'VALIDATED' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Validé
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">Brouillon</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedCardId(card.id)}
                        className="flex-1 px-2.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-md cursor-pointer"
                      >
                        Appréciations
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewState({
                            title: `Bulletin · ${card.studentLastName} ${card.studentFirstName} (${card.termName})`,
                            endpointPath: `/report-cards/${card.id}/pdf`,
                            filename: `bulletin-${card.studentMatricule}-${card.termName}.pdf`.replace(
                              /\s+/g,
                              '_'
                            ),
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Imprimer
                      </button>
                      <button
                        type="button"
                        disabled={downloadingKey === `${card.id}-pdf`}
                        onClick={() =>
                          handleDownloadFile(
                            card.id,
                            'pdf',
                            card.studentMatricule,
                            card.termName
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        disabled={downloadingKey === `${card.id}-docx`}
                        onClick={() =>
                          handleDownloadFile(
                            card.id,
                            'docx',
                            card.studentMatricule,
                            card.termName
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-950/80 rounded-md cursor-pointer disabled:opacity-50"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Word
                      </button>
                      {canManage && !isClosedYear && card.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteCardTarget({
                              id: card.id,
                              studentName: `${card.studentFirstName} ${card.studentLastName}`,
                              termName: card.termName,
                            })
                          }
                          aria-label={`Supprimer le bulletin de ${card.studentFirstName} ${card.studentLastName}`}
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center px-2.5 py-2 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop report cards table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                      <th className="py-3 px-6">Élève</th>
                      <th className="py-3 px-4">Moyenne</th>
                      <th className="py-3 px-4">Rang niveau</th>
                      <th className="py-3 px-4">Assiduité</th>
                      <th className="py-3 px-4">Mention</th>
                      <th className="py-3 px-4">Statut</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {data.items.map((card) => (
                      <tr key={card.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                        <td className="py-3.5 px-6">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {card.studentLastName} {card.studentFirstName}
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {card.studentMatricule}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold tabular-nums">
                          {card.generalAverage !== null ? (
                            <span
                              className={
                                card.generalAverage >= 10 ? 'text-slate-900 dark:text-slate-100' : 'text-red-700 dark:text-red-400'
                              }
                            >
                              {card.generalAverage.toFixed(2)} / 20
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {card.rank !== null ? `${card.rank}e / ${card.totalStudents}` : 'Non classé'}
                          </p>
                          <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {card.cohortLabel}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          {card.absencesCount} abs. · {card.latesCount} ret.
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                          {card.honorMention || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          {card.status === 'VALIDATED' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Validé
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">Brouillon</span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedCardId(card.id)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded cursor-pointer"
                            >
                              Appréciations
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewState({
                                  title: `Bulletin · ${card.studentLastName} ${card.studentFirstName} (${card.termName})`,
                                  endpointPath: `/report-cards/${card.id}/pdf`,
                                  filename: `bulletin-${card.studentMatricule}-${card.termName}.pdf`.replace(
                                    /\s+/g,
                                    '_'
                                  ),
                                })
                              }
                              title="Aperçu PDF et impression"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Imprimer
                            </button>
                            <button
                              type="button"
                              disabled={downloadingKey === `${card.id}-pdf`}
                              onClick={() =>
                                handleDownloadFile(
                                  card.id,
                                  'pdf',
                                  card.studentMatricule,
                                  card.termName
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded cursor-pointer disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              disabled={downloadingKey === `${card.id}-docx`}
                              onClick={() =>
                                handleDownloadFile(
                                  card.id,
                                  'docx',
                                  card.studentMatricule,
                                  card.termName
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-950/80 rounded cursor-pointer disabled:opacity-50"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Word
                            </button>
                            {canManage && !isClosedYear && card.status === 'DRAFT' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteCardTarget({
                                    id: card.id,
                                    studentName: `${card.studentFirstName} ${card.studentLastName}`,
                                    termName: card.termName,
                                  })
                                }
                                aria-label={`Supprimer le bulletin de ${card.studentFirstName} ${card.studentLastName}`}
                                title="Supprimer le bulletin brouillon"
                                className="inline-flex items-center justify-center p-1.5 text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Tiroir détail & appréciations du bulletin */}
      <DetailDrawer
        open={selectedCardId !== null}
        onClose={() => setSelectedCardId(null)}
        title={
          detail
            ? `${detail.studentLastName} ${detail.studentFirstName}`
            : 'Détail du bulletin'
        }
        subtitle={
          detail
            ? `${detail.className} · ${detail.termName} · ${
                detail.generalAverage !== null ? `${detail.generalAverage.toFixed(2)} / 20` : '—'
              }`
            : 'Chargement...'
        }
        footer={
          detail ? (
            <>
              <button
                type="button"
                onClick={() =>
                  setPreviewState({
                    title: `Bulletin · ${detail.studentLastName} ${detail.studentFirstName} (${detail.termName})`,
                    endpointPath: `/report-cards/${detail.id}/pdf`,
                    filename: `bulletin-${detail.studentMatricule}-${detail.termName}.pdf`.replace(
                      /\s+/g,
                      '_'
                    ),
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer
              </button>
              <button
                type="button"
                disabled={downloadingKey === `${detail.id}-pdf`}
                onClick={() =>
                  handleDownloadFile(detail.id, 'pdf', detail.studentMatricule, detail.termName)
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                PDF
              </button>
              <button
                type="button"
                disabled={downloadingKey === `${detail.id}-docx`}
                onClick={() =>
                  handleDownloadFile(detail.id, 'docx', detail.studentMatricule, detail.termName)
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-950/80 rounded-md cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                Word (.docx)
              </button>

              {canManage && !isClosedYear && (
                <button
                  type="button"
                  disabled={statusToggleMutation.isPending}
                  onClick={() =>
                    statusToggleMutation.mutate({
                      id: detail.id,
                      action: detail.status === 'VALIDATED' ? 'reopen' : 'validate',
                    })
                  }
                  className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium rounded-md cursor-pointer ${
                    detail.status === 'VALIDATED'
                      ? 'text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      : 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                  }`}
                >
                  {detail.status === 'VALIDATED' ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Repasser en brouillon
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Valider le bulletin
                    </>
                  )}
                </button>
              )}

              {canManage && !isClosedYear && detail.status === 'DRAFT' && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteCardTarget({
                      id: detail.id,
                      studentName: `${detail.studentFirstName} ${detail.studentLastName}`,
                      termName: detail.termName,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer
                </button>
              )}

              {detail.status === 'DRAFT' && !isClosedYear && (
                <button
                  type="button"
                  disabled={saveDetailMutation.isPending}
                  onClick={() => saveDetailMutation.mutate()}
                  className="px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
                >
                  {saveDetailMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {detailQuery.isLoading ? (
          <TableSkeleton rows={5} cols={3} />
        ) : detailQuery.isError || !detail ? (
          <ErrorBanner message="Impossible de charger le détail du bulletin." />
        ) : (
          <div className="space-y-5">
            {/* Aperçu officiel de l'en-tête du bulletin (identique à l'export PDF / Word) */}
            <div className="rounded-lg bg-[#0F172A] text-white px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {headerLogoSrc ? (
                  <div className="w-11 h-11 rounded-md bg-white p-1 flex items-center justify-center shrink-0">
                    <img
                      src={headerLogoSrc}
                      alt={headerSchoolName}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <AcademiaLogo
                    size="sm"
                    showWordmark={false}
                    tone="dark-surface"
                    appName={headerSchoolName}
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wide text-white truncate">
                    {headerSchoolName}
                  </p>
                  {headerAddress && (
                    <p className="text-[11px] text-slate-300 truncate">{headerAddress}</p>
                  )}
                  {(headerPhone || headerEmail) && (
                    <p className="text-[11px] text-slate-300 truncate">
                      {[headerPhone ? `Tél. : ${headerPhone}` : '', headerEmail]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-white">
                  {detail.isFinalTerm ? 'Bulletin final' : 'Bulletin scolaire'}
                </p>
                <p className="text-[11px] text-indigo-200">{detail.termName}</p>
                <p className="text-[10px] text-slate-300">Année {detail.academicYearName}</p>
                {detail.academicYearSlogan && (
                  <p className="text-[10px] italic text-indigo-100 max-w-44 whitespace-normal">
                    {detail.academicYearSlogan}
                  </p>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-3">
              Format demi-A4 (148,5 × 210 mm — 2 bulletins par feuille A4 paysage)
            </p>

            {/* Identité élève avec photo (ou initiales) */}
            <div className="flex items-center gap-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-3">
              <div className="w-12 h-14 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                {sanitizeImageSrc(detail.studentPhotoUrl) ? (
                  <img
                    src={sanitizeImageSrc(detail.studentPhotoUrl)!}
                    alt={`${detail.studentFirstName} ${detail.studentLastName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-slate-500 dark:text-slate-400 tracking-wide">
                    {getStudentInitials(detail.studentFirstName, detail.studentLastName)}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {detail.studentLastName} {detail.studentFirstName}
                </p>
                <p className="font-mono text-slate-500 dark:text-slate-400">
                  {detail.studentMatricule} · {detail.className}
                  {detail.studentDateOfBirth ? ` · Né(e) le ${detail.studentDateOfBirth}` : ''}
                </p>
                <p className="text-slate-600 dark:text-slate-300 truncate">
                  Titulaire :{' '}
                  <strong className="font-medium text-slate-900 dark:text-slate-100">
                    {detail.homeroomTeacherFullName || 'Non renseigné'}
                  </strong>
                </p>
              </div>
            </div>

            {detail.status === 'DRAFT' && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p>
                  Document provisoire (brouillon) — cliquez sur{' '}
                  <strong>Valider le bulletin</strong> pour générer et afficher le code unique, le sceau et le QR code officiel (aperçu, PDF et Word).
                </p>
              </div>
            )}

            {detail.status === 'VALIDATED' && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 p-3.5 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <p>
                    Bulletin validé et verrouillé — prêt pour l’impression et l’export officiel.
                  </p>
                </div>

                {detail.verificationCode && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 pt-2.5 border-t border-emerald-200/80 dark:border-emerald-800/60">
                    {detail.verificationQrDataUrl && (
                      <div className="w-24 h-24 rounded-md bg-white border border-slate-200 p-1.5 flex items-center justify-center shrink-0">
                        <img
                          src={sanitizeImageSrc(detail.verificationQrDataUrl) ?? undefined}
                          alt={`QR code de vérification ${detail.verificationCode}`}
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                        Authenticité officielle
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 px-2.5 py-1 rounded border border-emerald-200 dark:border-emerald-800/70 tracking-wide">
                          {detail.verificationCode}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(detail.verificationCode!);
                              toast.success('Code de vérification copié.');
                            } catch {
                              toast.error('Impossible de copier le code.');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copier
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {detail.verificationSeal && (
                          <span>
                            Sceau :{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-200">
                              {detail.verificationSeal}
                            </strong>
                          </span>
                        )}
                        {detail.validatedAt && (
                          <span>Validé le {detail.validatedAt.slice(0, 10)}</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                        Scannez ce QR code avec l’appareil photo d’un téléphone (sans application ni Internet) pour vérifier le résumé officiel.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Synthèse cohorte niveau + série + assiduité */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-slate-50/50 dark:bg-slate-800/30">
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Moyenne élève</p>
                <p className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {detail.generalAverage !== null ? `${detail.generalAverage.toFixed(2)} / 20` : '—'}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Moy. {detail.cohortLabel}
                </p>
                <p className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
                  {(detail.cohortAverage ?? detail.classAverage) !== null
                    ? `${(detail.cohortAverage ?? detail.classAverage)!.toFixed(2)} / 20`
                    : '—'}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Rang niveau</p>
                <p className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  {detail.rank !== null ? `${detail.rank}e / ${detail.totalStudents}` : '—'}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Assiduité</p>
                <p
                  className={`mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums ${
                    detail.absencesCount > 0 || detail.latesCount > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {detail.absencesCount} abs. · {detail.latesCount} ret.
                </p>
              </div>
            </div>

            {/* Graphique de progression Élève vs Niveau */}
            <ProgressionChart
              points={
                detail.progressionSeries && detail.progressionSeries.length > 0
                  ? detail.progressionSeries
                  : [
                      {
                        termId: detail.termId,
                        termName: detail.termName,
                        orderIndex: detail.termOrderIndex,
                        studentAverage: detail.generalAverage,
                        cohortAverage: detail.cohortAverage ?? detail.classAverage,
                        rank: detail.rank,
                        totalStudents: detail.totalStudents,
                        isCurrent: true,
                      },
                    ]
              }
              cohortLabel={detail.cohortLabel}
              compact
            />

            {/* Bilan annuel affiché automatiquement sur la dernière période */}
            {detail.isFinalTerm && detail.annualSummary && (
              <div className="border border-indigo-200 dark:border-indigo-800/70 rounded-lg bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                      Bilan annuel — 2e moitié de la feuille A4
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Synthèse des périodes précédentes et moyenne annuelle ({detail.cohortLabel})
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-sm font-bold text-indigo-800 dark:text-indigo-300">
                      {detail.annualSummary.annualAverage !== null
                        ? `${detail.annualSummary.annualAverage.toFixed(2)} / 20`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Rang annuel :{' '}
                      {detail.annualSummary.annualRank !== null
                        ? `${detail.annualSummary.annualRank}e / ${detail.annualSummary.cohortTotalStudents}`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        <th className="py-2 px-3">Période</th>
                        <th className="py-2 px-2 text-right">Élève</th>
                        <th className="py-2 px-2 text-right">Niveau</th>
                        <th className="py-2 px-2 text-center">Rang niv.</th>
                        <th className="py-2 px-2 text-center">Abs.</th>
                        <th className="py-2 px-2 text-center">Ret.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {detail.annualSummary.periods.map((p) => (
                        <tr key={p.termId}>
                          <td className="py-2 px-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                            {p.termName}
                          </td>
                          <td className="py-2 px-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {p.studentAverage !== null ? p.studentAverage.toFixed(2) : '—'}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                            {p.cohortAverage !== null ? p.cohortAverage.toFixed(2) : '—'}
                          </td>
                          <td className="py-2 px-2 text-center text-slate-700 dark:text-slate-300">
                            {p.rank !== null ? `${p.rank}e / ${p.totalStudents}` : '—'}
                          </td>
                          <td
                            className={`py-2 px-2 text-center ${
                              p.absencesCount > 0
                                ? 'font-semibold text-amber-700 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {p.absencesCount}
                          </td>
                          <td
                            className={`py-2 px-2 text-center ${
                              p.latesCount > 0
                                ? 'font-semibold text-orange-700 dark:text-orange-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {p.latesCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/50 font-mono tabular-nums text-[11px] font-semibold">
                        <td colSpan={4} className="py-2 px-3 font-sans text-slate-700 dark:text-slate-200">
                          Total annuel assiduité
                        </td>
                        <td className="py-2 px-2 text-center text-amber-800 dark:text-amber-300">
                          {detail.annualSummary.periods.reduce((acc, p) => acc + p.absencesCount, 0)}
                        </td>
                        <td className="py-2 px-2 text-center text-orange-800 dark:text-orange-300">
                          {detail.annualSummary.periods.reduce((acc, p) => acc + p.latesCount, 0)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-md">
              {detail.subjects.map((sub) => (
                <div key={sub.classSubjectId} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 mr-2">
                        {sub.subjectCode}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {sub.subjectName}
                      </span>
                      <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                        coeff. {sub.coefficient}
                      </span>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-right shrink-0">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {sub.subjectAverage !== null ? `${sub.subjectAverage.toFixed(2)}` : '—'}
                      </span>
                      <span className="text-slate-400">
                        {' '}
                        / cl.{' '}
                        {sub.classSubjectAverage !== null
                          ? sub.classSubjectAverage.toFixed(2)
                          : '—'}
                      </span>
                    </div>
                  </div>
                  <input
                    type="text"
                    disabled={detail.status === 'VALIDATED' || isClosedYear}
                    value={subjectRemarksDraft[sub.classSubjectId] ?? ''}
                    onChange={(e) =>
                      setSubjectRemarksDraft((prev) => ({
                        ...prev,
                        [sub.classSubjectId]: e.target.value,
                      }))
                    }
                    placeholder="Appréciation du professeur dans la matière..."
                    className="w-full px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-70"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Décision de passage (Rang niveau :{' '}
                  <span className="font-mono tabular-nums">
                    {detail.levelRank ?? '—'}/{detail.levelTotalStudents || '—'}
                  </span>
                  )
                </label>
                <select
                  disabled={!canManage || isClosedYear}
                  value={detail.promotionDecision ?? 'A_DELIBERER'}
                  onChange={async (e) => {
                    const nextDecision = e.target.value;
                    try {
                      await apiFetch(`/report-cards/${detail.id}/decision`, {
                        method: 'PATCH',
                        body: JSON.stringify({ promotionDecision: nextDecision }),
                      });
                      void queryClient.invalidateQueries({ queryKey: ['report-cards'] });
                      void queryClient.invalidateQueries({ queryKey: ['report-card-detail', detail.id] });
                    } catch {
                      // Handled silently if forbidden
                    }
                  }}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                >
                  <option value="A_DELIBERER">À délibérer</option>
                  <option value="ADMIS">Admis(e)</option>
                  <option value="REDOUBLE">Redouble</option>
                  <option value="ORIENTE">Orienté(e)</option>
                  <option value="EXCLU">Exclu(e)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Distinction / Mention du conseil
                </label>
                <select
                  disabled={!canManage || detail.status === 'VALIDATED' || isClosedYear}
                  value={honorMention}
                  onChange={(e) => setHonorMention(e.target.value)}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                >
                  {HONOR_MENTIONS.map((m) => (
                    <option key={m || 'none'} value={m}>
                      {m || 'Aucune mention particulière'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Appréciation générale du conseil de classe
                </label>
                <textarea
                  rows={3}
                  disabled={!canManage || detail.status === 'VALIDATED' || isClosedYear}
                  value={councilRemark}
                  onChange={(e) => setCouncilRemark(e.target.value)}
                  placeholder="Bilan trimestriel, attitude en classe et conseils..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                />
              </div>
            </div>

            {/* Aperçu des cases de signature imprimées (vierges à signer au stylo) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
              <div className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 p-3 flex flex-col justify-between min-h-[96px]">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Titulaire de classe
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {detail.homeroomTeacherFullName || 'Non renseigné'}
                  </p>
                </div>
                <div className="pt-5 border-b border-dashed border-slate-300 dark:border-slate-600 flex justify-end">
                  <span className="text-[10px] text-slate-400 pb-0.5">Signature</span>
                </div>
              </div>

              <div className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 p-3 flex flex-col justify-between min-h-[96px]">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {settingsQuery.data?.prefectTitle?.trim() || 'Préfet d’études'}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {settingsQuery.data?.prefectName?.trim() || 'Non renseigné'}
                  </p>
                </div>
                <div className="pt-5 border-b border-dashed border-slate-300 dark:border-slate-600 flex justify-end">
                  <span className="text-[10px] text-slate-400 pb-0.5">Signature</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </DetailDrawer>

      <ConfirmModal
        open={Boolean(deleteCardTarget)}
        title={
          deleteCardTarget
            ? `Supprimer le bulletin de ${deleteCardTarget.studentName} ?`
            : 'Supprimer le bulletin ?'
        }
        description={
          deleteCardTarget
            ? `Le bulletin brouillon de la période « ${deleteCardTarget.termName} » et ses appréciations par matière seront supprimés définitivement. Vous pourrez le régénérer ultérieurement depuis les notes.`
            : ''
        }
        confirmLabel="Supprimer le bulletin"
        danger
        isPending={deleteCardMutation.isPending}
        onConfirm={() => deleteCardTarget && deleteCardMutation.mutate(deleteCardTarget.id)}
        onCancel={() => setDeleteCardTarget(null)}
      />

      <VerifyReportCardModal
        open={verifyModalOpen}
        onClose={() => setVerifyModalOpen(false)}
      />

      <PdfPreviewModal
        open={Boolean(previewState)}
        title={previewState?.title ?? 'Aperçu du bulletin'}
        endpointPath={previewState?.endpointPath ?? null}
        filename={previewState?.filename ?? 'bulletin.pdf'}
        onClose={() => setPreviewState(null)}
      />
    </AppLayout>
  );
}

function VerifyReportCardModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [codeInput, setCodeInput] = useState('');
  const [result, setResult] = useState<ReportCardVerificationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    if (!open) {
      setCodeInput('');
      setResult(null);
      setErrorMessage(null);
      setIsChecking(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (cleaned.length < 6) {
      setErrorMessage('Saisissez un code de vérification complet (ex. : ACA-2026-XXXXXX-XXXX).');
      setResult(null);
      return;
    }
    setIsChecking(true);
    setErrorMessage(null);
    setResult(null);
    try {
      const data = await apiFetch<ReportCardVerificationResult>(
        `/report-cards/verify?code=${encodeURIComponent(cleaned)}`
      );
      setResult(data);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Vérification impossible pour le moment.'
      );
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-rc-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div>
              <h2
                id="verify-rc-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                Vérifier l’authenticité d’un bulletin
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Contrôle interne hors ligne par code officiel et sceau d’intégrité
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="verify-rc-code-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Code unique imprimé sur le bulletin
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="verify-rc-code-input"
                type="text"
                autoFocus
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Ex. : ACA-2026-K7M4XP-9Q2B"
                className="flex-1 px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={isChecking}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60 shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                {isChecking ? 'Vérification...' : 'Vérifier'}
              </button>
            </div>
          </div>

          {errorMessage && (
            <div className="px-3.5 py-2.5 rounded-md bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {result && result.status === 'VALID' && result.card && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    Bulletin authentique et intact
                  </p>
                  <p className="text-xs text-emerald-800/90 dark:text-emerald-300">
                    {result.message}
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-emerald-200/80 dark:border-emerald-800/60 text-xs">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Élève</dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100">
                    {result.card.studentFullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Matricule</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100">
                    {result.card.studentMatricule}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Classe / Cohorte</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {result.card.className}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Période</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {result.card.termName} ({result.card.academicYearName})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Moyenne / Rang</dt>
                  <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {result.card.generalAverage !== null
                      ? `${result.card.generalAverage.toFixed(2)} / 20`
                      : '—'}{' '}
                    {result.card.rank !== null
                      ? `(${result.card.rank}e / ${result.card.totalStudents})`
                      : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Assiduité</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100">
                    {result.card.absencesCount} abs. · {result.card.latesCount} ret.
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-500 dark:text-slate-400">Sceau vérifié</dt>
                  <dd className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                    {result.card.verificationSeal} · Intégrité confirmée
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {result && result.status === 'TAMPERED' && (
            <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/45 p-4 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="text-sm font-bold text-red-900 dark:text-red-200">
                  Alerte d’intégrité : sceau invalide
                </p>
                <p className="text-red-800 dark:text-red-300">{result.message}</p>
              </div>
            </div>
          )}

          {result && result.status === 'REVOKED' && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/45 p-4 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  Ancien code révoqué
                </p>
                <p className="text-amber-800 dark:text-amber-300">{result.message}</p>
                {result.revokedAt && (
                  <p className="text-amber-700/90 dark:text-amber-400 font-mono">
                    Révoqué le {result.revokedAt.slice(0, 10)}
                  </p>
                )}
              </div>
            </div>
          )}

          {result && result.status === 'NOT_FOUND' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Code introuvable
                </p>
                <p className="text-slate-600 dark:text-slate-400">{result.message}</p>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
