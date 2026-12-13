import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Select,
  TableSkeleton,
  Textarea,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { initBackendBaseUrl, isTauri, saveBinaryFile } from '../../lib/tauri.ts';
import { apiFetch, apiUrl, ApiClientError, getAccessToken } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  ClassItem,
  ClassReportCardsResponse,
  MyReportCardsResponse,
  PaginatedResponse,
  ReportCardDetail,
  ReportCardItem,
} from '../../types/api.ts';

const HONOR_MENTIONS = [
  '',
  'Félicitations du conseil',
  'Tableau d’honneur',
  'Encouragements',
  'Mise en garde travail',
  'Mise en garde comportement',
] as const;

async function downloadReportCardFile(
  cardId: number,
  format: 'pdf' | 'docx',
  fallbackFilename: string
): Promise<void> {
  if (isTauri()) {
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

export function ReportCardsPage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaff = roleCodes.some((c) =>
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'TEACHER', 'SUPERVISOR'].includes(c)
  );

  if (!isStaff) {
    return <StudentParentReportCardsView />;
  }
  return <StaffReportCardsView />;
}

function StaffReportCardsView() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canManage = hasPermission('report_cards:manage');
  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');

  const [selectedYearId, setSelectedYearId] = useState<number>(0);
  const [selectedTermId, setSelectedTermId] = useState<number>(0);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [deleteCardTarget, setDeleteCardTarget] = useState<{
    id: number;
    studentName: string;
    termName: string;
  } | null>(null);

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
      queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
      queryClient.invalidateQueries({ queryKey: ['report-card-detail', updated.id] });
      toast.success(
        updated.status === 'VALIDATED'
          ? 'Bulletin validé et mis à disposition des familles.'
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

  const columns: DataTableColumn<ReportCardItem>[] = [
    {
      key: 'student',
      header: 'Élève',
      sortValue: (card) => `${card.studentLastName} ${card.studentFirstName}`,
      render: (card) => (
        <div className="flex items-center gap-3">
          <Avatar firstName={card.studentFirstName} lastName={card.studentLastName} size="sm" />
          <div>
            <p className="font-semibold text-[var(--ui-text)]">
              {card.studentLastName} {card.studentFirstName}
            </p>
            <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
              {card.studentMatricule}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'average',
      header: 'Moyenne',
      sortValue: (card) => card.generalAverage ?? -1,
      render: (card) => (
        <span className="font-mono font-bold tabular-nums">
          {card.generalAverage !== null ? (
            <span
              className={
                card.generalAverage >= 10
                  ? 'text-[var(--ui-text)]'
                  : 'text-red-600 dark:text-red-400'
              }
            >
              {card.generalAverage.toFixed(2)} / 20
            </span>
          ) : (
            <span className="text-[var(--ui-text-secondary)]">—</span>
          )}
        </span>
      ),
    },
    {
      key: 'rank',
      header: 'Rang',
      sortValue: (card) => card.rank ?? 9999,
      render: (card) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
          {card.rank !== null ? `${card.rank}e / ${card.totalStudents}` : '—'}
        </span>
      ),
    },
    {
      key: 'attendance',
      header: 'Assiduité',
      sortValue: (card) => card.absencesCount,
      render: (card) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
          {card.absencesCount} abs. · {card.latesCount} ret.
        </span>
      ),
    },
    {
      key: 'mention',
      header: 'Mention',
      sortValue: (card) => card.honorMention || '',
      render: (card) => (
        <span className="text-xs text-[var(--ui-text-secondary)]">
          {card.honorMention || '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      sortValue: (card) => (card.status === 'VALIDATED' ? 1 : 0),
      render: (card) =>
        card.status === 'VALIDATED' ? (
          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
            Validé
          </Badge>
        ) : (
          <Badge variant="warning">Brouillon</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (card) => (
        <div
          className="inline-flex items-center gap-1.5 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <Button size="xs" variant="outline" onClick={() => setSelectedCardId(card.id)}>
            Appréciations
          </Button>
          <Button
            size="xs"
            variant="secondary"
            loading={downloadingKey === `${card.id}-pdf`}
            leftIcon={<Download className="w-3.5 h-3.5" />}
            onClick={() =>
              handleDownloadFile(card.id, 'pdf', card.studentMatricule, card.termName)
            }
          >
            PDF
          </Button>
          <Button
            size="xs"
            variant="outline"
            loading={downloadingKey === `${card.id}-docx`}
            leftIcon={<FileText className="w-3.5 h-3.5" />}
            onClick={() =>
              handleDownloadFile(card.id, 'docx', card.studentMatricule, card.termName)
            }
          >
            Word
          </Button>
          {canManage && !isClosedYear && card.status === 'DRAFT' && (
            <Button
              size="xs"
              variant="ghost"
              className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
              aria-label={`Supprimer le bulletin de ${card.studentFirstName} ${card.studentLastName}`}
              title="Supprimer le bulletin brouillon"
              onClick={() =>
                setDeleteCardTarget({
                  id: card.id,
                  studentName: `${card.studentFirstName} ${card.studentLastName}`,
                  termName: card.termName,
                })
              }
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const primaryAction =
    canManage && !isClosedYear && selectedClassId > 0 && selectedTermId > 0 ? (
      <Button
        size="sm"
        variant="primary"
        loading={generateMutation.isPending}
        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        onClick={() => generateMutation.mutate()}
      >
        Générer / Actualiser les bulletins
      </Button>
    ) : undefined;

  return (
    <AppLayout
      title="Bulletins scolaires · Export PDF & Word"
      subtitle="Consolidez les moyennes et absences par trimestre, rédigez les appréciations du conseil de classe, validez les bulletins et exportez-les au format PDF ou Word (.docx)."
      actions={primaryAction}
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 flex-1">
              <FormField label="Année scolaire" htmlFor="rc-year">
                <Select
                  id="rc-year"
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

              <FormField label="Période" htmlFor="rc-term">
                <Select
                  id="rc-term"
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
                        {t.name}
                      </option>
                    ))
                  )}
                </Select>
              </FormField>

              <FormField label="Classe" htmlFor="rc-class">
                <Select
                  id="rc-class"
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
            </div>

            {canManage && !isClosedYear && data && data.stats.draftCount > 0 && (
              <Button
                size="sm"
                variant="secondary"
                className="text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 shrink-0"
                loading={validateAllMutation.isPending}
                leftIcon={<ShieldCheck className="w-4 h-4" />}
                onClick={() => validateAllMutation.mutate()}
              >
                Valider les {data.stats.draftCount} brouillon(s)
              </Button>
            )}
          </CardContent>
        </Card>

        {data && data.items.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                  Bulletins générés
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
                  {data.stats.totalCards}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                  Validés / Publiés
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                  {data.stats.validatedCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-[var(--ui-text-secondary)]">En brouillon</p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                  {data.stats.draftCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-[var(--ui-text-secondary)]">
                  Moyenne générale classe
                </p>
                <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--ui-accent)] font-mono tabular-nums">
                  {data.stats.classAverage !== null
                    ? `${data.stats.classAverage.toFixed(2)} / 20`
                    : '—'}
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {classCardsQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger les bulletins de cette classe."
            onRetry={() => classCardsQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={data?.items ?? []}
            columns={columns}
            getRowKey={(card) => card.id}
            isLoading={classCardsQuery.isLoading}
            skeletonRows={5}
            onRowClick={(card) => setSelectedCardId(card.id)}
            emptyTitle="Aucun bulletin généré pour cette classe et période"
            emptyDescription="Générez les bulletins pour calculer automatiquement les moyennes pondérées, le classement et le relevé d’assiduité de chaque élève."
            emptyAction={
              canManage && !isClosedYear && selectedClassId > 0 && selectedTermId > 0 ? (
                <Button
                  size="sm"
                  loading={generateMutation.isPending}
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={() => generateMutation.mutate()}
                >
                  Générer les bulletins maintenant
                </Button>
              ) : undefined
            }
            renderMobileCard={(card) => (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      firstName={card.studentFirstName}
                      lastName={card.studentLastName}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ui-text)] truncate">
                        {card.studentLastName} {card.studentFirstName}
                      </p>
                      <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                        {card.studentMatricule}
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    {card.generalAverage !== null ? (
                      <p
                        className={`text-sm font-bold ${
                          card.generalAverage >= 10
                            ? 'text-[var(--ui-text)]'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {card.generalAverage.toFixed(2)} / 20
                      </p>
                    ) : (
                      <p className="text-sm text-[var(--ui-text-secondary)]">—</p>
                    )}
                    <p className="text-[11px] text-[var(--ui-text-secondary)]">
                      {card.rank !== null ? `${card.rank}e / ${card.totalStudents}` : 'Non classé'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-[var(--ui-text-secondary)] font-mono tabular-nums">
                    {card.absencesCount} abs. · {card.latesCount} ret.
                    {card.honorMention ? (
                      <span className="font-sans text-[var(--ui-text)]">
                        {' '}
                        · {card.honorMention}
                      </span>
                    ) : null}
                  </div>
                  {card.status === 'VALIDATED' ? (
                    <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                      Validé
                    </Badge>
                  ) : (
                    <Badge variant="warning">Brouillon</Badge>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => setSelectedCardId(card.id)}
                  >
                    Appréciations
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={downloadingKey === `${card.id}-pdf`}
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={() =>
                      handleDownloadFile(card.id, 'pdf', card.studentMatricule, card.termName)
                    }
                  >
                    PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={downloadingKey === `${card.id}-docx`}
                    leftIcon={<FileText className="w-3.5 h-3.5" />}
                    onClick={() =>
                      handleDownloadFile(card.id, 'docx', card.studentMatricule, card.termName)
                    }
                  >
                    Word
                  </Button>
                  {canManage && !isClosedYear && card.status === 'DRAFT' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 dark:text-red-400"
                      aria-label={`Supprimer le bulletin de ${card.studentFirstName} ${card.studentLastName}`}
                      onClick={() =>
                        setDeleteCardTarget({
                          id: card.id,
                          studentName: `${card.studentFirstName} ${card.studentLastName}`,
                          termName: card.termName,
                        })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )}
          />
        )}
      </div>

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
              <Button
                size="sm"
                variant="secondary"
                loading={downloadingKey === `${detail.id}-pdf`}
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() =>
                  handleDownloadFile(detail.id, 'pdf', detail.studentMatricule, detail.termName)
                }
              >
                PDF
              </Button>
              <Button
                size="sm"
                variant="outline"
                loading={downloadingKey === `${detail.id}-docx`}
                leftIcon={<FileText className="w-3.5 h-3.5" />}
                onClick={() =>
                  handleDownloadFile(detail.id, 'docx', detail.studentMatricule, detail.termName)
                }
              >
                Word (.docx)
              </Button>

              {canManage && !isClosedYear && (
                <Button
                  size="sm"
                  variant={detail.status === 'VALIDATED' ? 'outline' : 'secondary'}
                  className={
                    detail.status === 'VALIDATED'
                      ? ''
                      : 'text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                  }
                  loading={statusToggleMutation.isPending}
                  leftIcon={
                    detail.status === 'VALIDATED' ? (
                      <Unlock className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )
                  }
                  onClick={() =>
                    statusToggleMutation.mutate({
                      id: detail.id,
                      action: detail.status === 'VALIDATED' ? 'reopen' : 'validate',
                    })
                  }
                >
                  {detail.status === 'VALIDATED'
                    ? 'Repasser en brouillon'
                    : 'Valider le bulletin'}
                </Button>
              )}

              {canManage && !isClosedYear && detail.status === 'DRAFT' && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-red-600 dark:text-red-400"
                  leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setDeleteCardTarget({
                      id: detail.id,
                      studentName: `${detail.studentFirstName} ${detail.studentLastName}`,
                      termName: detail.termName,
                    })
                  }
                >
                  Supprimer
                </Button>
              )}

              {detail.status === 'DRAFT' && !isClosedYear && (
                <Button
                  size="sm"
                  variant="primary"
                  loading={saveDetailMutation.isPending}
                  onClick={() => saveDetailMutation.mutate()}
                >
                  Enregistrer
                </Button>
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
            {detail.status === 'VALIDATED' && (
              <div className="px-4 py-3 bg-emerald-500/10 border border-emerald-500/25 rounded-[var(--radius-md)] text-xs text-emerald-700 dark:text-emerald-300">
                Bulletin validé et verrouillé — visible dans l’espace élève et parent.
              </div>
            )}

            <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
              {detail.subjects.map((sub) => (
                <div key={sub.classSubjectId} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="primary" className="font-mono">
                        {sub.subjectCode}
                      </Badge>
                      <span className="text-sm font-semibold text-[var(--ui-text)]">
                        {sub.subjectName}
                      </span>
                      <span className="text-xs text-[var(--ui-text-secondary)]">
                        coeff. {sub.coefficient}
                      </span>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-right shrink-0">
                      <span className="font-bold text-[var(--ui-text)]">
                        {sub.subjectAverage !== null ? `${sub.subjectAverage.toFixed(2)}` : '—'}
                      </span>
                      <span className="text-[var(--ui-text-secondary)]">
                        {' '}
                        / cl.{' '}
                        {sub.classSubjectAverage !== null
                          ? sub.classSubjectAverage.toFixed(2)
                          : '—'}
                      </span>
                    </div>
                  </div>
                  <Input
                    controlSize="sm"
                    disabled={detail.status === 'VALIDATED' || isClosedYear}
                    value={subjectRemarksDraft[sub.classSubjectId] ?? ''}
                    onChange={(e) =>
                      setSubjectRemarksDraft((prev) => ({
                        ...prev,
                        [sub.classSubjectId]: e.target.value,
                      }))
                    }
                    placeholder="Appréciation du professeur dans la matière..."
                  />
                </div>
              ))}
            </div>

            <div className="space-y-4 pt-3 border-t border-[var(--ui-border)]">
              <FormField label="Distinction / Mention du conseil" htmlFor="rc-mention">
                <Select
                  id="rc-mention"
                  disabled={!canManage || detail.status === 'VALIDATED' || isClosedYear}
                  value={honorMention}
                  onChange={(e) => setHonorMention(e.target.value)}
                >
                  {HONOR_MENTIONS.map((m) => (
                    <option key={m || 'none'} value={m}>
                      {m || 'Aucune mention particulière'}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Appréciation générale du conseil de classe" htmlFor="rc-remark">
                <Textarea
                  id="rc-remark"
                  rows={3}
                  disabled={!canManage || detail.status === 'VALIDATED' || isClosedYear}
                  value={councilRemark}
                  onChange={(e) => setCouncilRemark(e.target.value)}
                  placeholder="Bilan trimestriel, attitude en classe et conseils..."
                />
              </FormField>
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
    </AppLayout>
  );
}

function StudentParentReportCardsView() {
  const toast = useToast();
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['my-report-cards'],
    queryFn: () => apiFetch<MyReportCardsResponse>('/report-cards/my-cards'),
  });

  const handleDownload = async (
    id: number,
    format: 'pdf' | 'docx',
    matricule: string,
    termName: string
  ) => {
    setDownloadingKey(`${id}-${format}`);
    try {
      await downloadReportCardFile(
        id,
        format,
        `bulletin-${matricule}-${termName}.${format}`.replace(/\s+/g, '_')
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Téléchargement impossible.');
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <AppLayout
      title="Bulletins scolaires officiels"
      subtitle="Consultez et téléchargez au format PDF ou Word (.docx) les bulletins validés par le conseil de classe."
    >
      {query.isLoading ? (
        <TableSkeleton rows={4} cols={4} />
      ) : query.isError ? (
        <ErrorBanner
          message="Impossible de charger vos bulletins scolaires."
          onRetry={() => query.refetch()}
        />
      ) : !query.data || query.data.items.length === 0 ? (
        <EmptyState
          title="Aucun bulletin validé disponible"
          description="Vos bulletins trimestriels apparaîtront ici dès leur validation officielle par la direction."
        />
      ) : (
        <Card>
          <div className="divide-y divide-[var(--ui-border-subtle)]">
            {query.data.items.map((card) => (
              <div
                key={card.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ui-text-secondary)]">
                    <Badge variant="primary">{card.termName}</Badge>
                    <span>{card.academicYearName}</span>
                    <span>·</span>
                    <span>{card.className}</span>
                  </div>
                  <h2 className="text-base font-semibold text-[var(--ui-text)]">
                    {card.studentLastName} {card.studentFirstName}
                  </h2>
                  <p className="text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                    Moyenne :{' '}
                    <strong className="text-[var(--ui-text)]">
                      {card.generalAverage !== null
                        ? `${card.generalAverage.toFixed(2)} / 20`
                        : '—'}
                    </strong>
                    {card.rank !== null ? ` · Rang : ${card.rank}e / ${card.totalStudents}` : ''}
                    {card.honorMention ? ` · ${card.honorMention}` : ''}
                  </p>
                  {card.councilRemark && (
                    <p className="text-xs text-[var(--ui-text-secondary)]">{card.councilRemark}</p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={downloadingKey === `${card.id}-pdf`}
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={() =>
                      handleDownload(card.id, 'pdf', card.studentMatricule, card.termName)
                    }
                  >
                    Télécharger PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={downloadingKey === `${card.id}-docx`}
                    leftIcon={<FileText className="w-3.5 h-3.5" />}
                    onClick={() =>
                      handleDownload(card.id, 'docx', card.studentMatricule, card.termName)
                    }
                  >
                    Télécharger Word
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </AppLayout>
  );
}
