import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  CheckSquare,
  Download,
  FileArchive,
  FileText,
  Printer,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PdfPreviewModal } from '../../components/PdfPreviewModal.tsx';
import { ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { initBackendBaseUrl, isDesktop, saveBinaryFile } from '../../lib/desktop.ts';
import { apiFetch, ApiClientError, apiUrl, getAccessToken } from '../../services/apiClient.ts';

interface CatalogModuleItem {
  key: string;
  label: string;
  shortLabel: string;
  description: string;
  supportsYearFilter: boolean;
  supportsTermFilter: boolean;
  supportsClassFilter: boolean;
  count: number;
}

interface ArchiveCatalogResponse {
  scopeLabel: string;
  modules: CatalogModuleItem[];
}

interface AcademicYearOption {
  id: number;
  name: string;
  status: string;
}

interface TermOption {
  id: number;
  name: string;
  academicYearId: number;
}

interface ClassOption {
  id: number;
  name: string;
  academicYearId: number;
  isArchived?: boolean;
}

type BundleMode = 'zip' | 'single';
type BundleFormat = 'pdf' | 'docx' | 'both';

export function ArchivesPanel() {
  const toast = useToast();

  const [selectedYearId, setSelectedYearId] = useState<number>(0);
  const [selectedTermId, setSelectedTermId] = useState<number>(0);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [initializedSelection, setInitializedSelection] = useState(false);

  const [mode, setMode] = useState<BundleMode>('zip');
  const [format, setFormat] = useState<BundleFormat>('pdf');
  const [generating, setGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const yearsQuery = useQuery({
    queryKey: ['archive-scope-years'],
    queryFn: () => apiFetch<{ items: AcademicYearOption[] }>('/academic-years'),
  });

  const termsQuery = useQuery({
    queryKey: ['archive-scope-terms', selectedYearId],
    queryFn: () =>
      apiFetch<{ items: TermOption[] }>(
        `/academic-years/${selectedYearId}/terms`
      ),
    enabled: selectedYearId > 0,
  });

  const classesQuery = useQuery({
    queryKey: ['archive-scope-classes', selectedYearId],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '200' });
      if (selectedYearId > 0) qs.set('academicYearId', String(selectedYearId));
      return apiFetch<{ items: ClassOption[] }>(`/classes?${qs.toString()}`);
    },
  });

  const catalogParams = useMemo(() => {
    const qs = new URLSearchParams();
    if (selectedYearId > 0) qs.set('academicYearId', String(selectedYearId));
    if (selectedTermId > 0) qs.set('termId', String(selectedTermId));
    if (selectedClassId > 0) qs.set('classId', String(selectedClassId));
    return qs.toString();
  }, [selectedYearId, selectedTermId, selectedClassId]);

  const catalogQuery = useQuery({
    queryKey: ['archive-catalog', catalogParams],
    queryFn: () =>
      apiFetch<ArchiveCatalogResponse>(
        `/archives/catalog${catalogParams ? `?${catalogParams}` : ''}`
      ),
  });

  const modules = catalogQuery.data?.modules ?? [];

  useEffect(() => {
    if (!initializedSelection && modules.length > 0) {
      setSelectedModules(modules.map((m) => m.key));
      setInitializedSelection(true);
    }
  }, [initializedSelection, modules]);

  // Reset dependent filters when year changes
  useEffect(() => {
    setSelectedTermId(0);
    setSelectedClassId(0);
  }, [selectedYearId]);

  const handleModeChange = (nextMode: BundleMode) => {
    setMode(nextMode);
    if (nextMode === 'single' && format === 'both') {
      setFormat('pdf');
    }
  };

  const toggleModule = (key: string) => {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const selectAll = () => setSelectedModules(modules.map((m) => m.key));
  const selectNone = () => setSelectedModules([]);

  const selectedCount = selectedModules.length;
  const totalSelectedRecords = modules
    .filter((m) => selectedModules.includes(m.key))
    .reduce((sum, m) => sum + m.count, 0);

  const dateTag = new Date().toISOString().slice(0, 10);
  const previewEndpoint = useMemo(() => {
    if (selectedModules.length === 0) return null;
    const qs = new URLSearchParams();
    qs.set('modules', selectedModules.join(','));
    if (selectedYearId > 0) qs.set('academicYearId', String(selectedYearId));
    if (selectedTermId > 0) qs.set('termId', String(selectedTermId));
    if (selectedClassId > 0) qs.set('classId', String(selectedClassId));
    return `/archives/bundle-preview?${qs.toString()}`;
  }, [selectedModules, selectedYearId, selectedTermId, selectedClassId]);

  const handleGenerateArchive = async () => {
    if (selectedModules.length === 0) {
      toast.error('Sélectionnez au moins un module à archiver.');
      return;
    }

    setGenerating(true);
    try {
      if (isDesktop()) {
        await initBackendBaseUrl();
      }
      const token = await getAccessToken();
      if (!token) {
        throw new Error('Session expirée. Veuillez vous reconnecter.');
      }

      const response = await fetch(apiUrl('/archives/bundle'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          modules: selectedModules,
          academicYearId: selectedYearId > 0 ? selectedYearId : null,
          termId: selectedTermId > 0 ? selectedTermId : null,
          classId: selectedClassId > 0 ? selectedClassId : null,
          mode,
          format,
        }),
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        throw new ApiClientError(
          errPayload?.error?.message || 'Échec de la génération de l’archive.',
          response.status,
          errPayload?.error?.code || 'ARCHIVE_ERROR'
        );
      }

      const blob = await response.blob();
      const extension =
        mode === 'zip' ? 'zip' : format === 'docx' ? 'docx' : 'pdf';
      const filename =
        mode === 'zip'
          ? `academia-archive-modules-${dateTag}.zip`
          : `academia-archive-complete-${dateTag}.${extension}`;

      const saved = await saveBinaryFile(blob, filename);
      if (saved) {
        toast.success(`Archive générée avec succès : ${filename}`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Impossible de générer l’archive demandée.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const activeClasses = (classesQuery.data?.items ?? []).filter((c) => !c.isArchived);

  return (
    <div className="space-y-5">
      {/* Scope & Options */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Archive complète en un clic
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Choisissez le périmètre et les modules à inclure. Générez un fichier ZIP classé par module
                ou un document unique consolidé (PDF ou Word), avec aperçu et impression directe.
              </p>
            </div>
          </div>

          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {selectedCount} module(s) · {totalSelectedRecords} entrée(s)
          </span>
        </div>

        {/* Scope selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label
              htmlFor="archive-year-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Année scolaire
            </label>
            <select
              id="archive-year-select"
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(Number(e.target.value))}
              className="w-full px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value={0}>Toutes les années</option>
              {(yearsQuery.data?.items ?? []).map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                  {year.status === 'ACTIVE' ? ' (active)' : year.status === 'CLOSED' ? ' (clôturée)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="archive-term-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Période (optionnel)
            </label>
            <select
              id="archive-term-select"
              value={selectedTermId}
              disabled={selectedYearId === 0}
              onChange={(e) => setSelectedTermId(Number(e.target.value))}
              className="w-full px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value={0}>
                {selectedYearId === 0 ? 'Choisir d’abord une année' : 'Toutes les périodes'}
              </option>
              {(termsQuery.data?.items ?? []).map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="archive-class-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Classe (optionnel)
            </label>
            <select
              id="archive-class-select"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(Number(e.target.value))}
              className="w-full px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value={0}>Toutes les classes</option>
              {activeClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Packaging & format options */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Mode de regroupement
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => handleModeChange('zip')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'zip'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <FileArchive className="w-3.5 h-3.5 shrink-0" />
                ZIP par module
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('single')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'single'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                Document unique
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Format de sortie
            </p>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => setFormat('pdf')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  format === 'pdf'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                PDF
              </button>
              <button
                type="button"
                onClick={() => setFormat('docx')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  format === 'docx'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Word (.docx)
              </button>
              <button
                type="button"
                disabled={mode === 'single'}
                onClick={() => setFormat('both')}
                title={mode === 'single' ? 'Disponible uniquement en mode ZIP' : undefined}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  mode === 'single'
                    ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                    : format === 'both'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer'
                }`}
              >
                PDF + Word
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modules catalog */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Modules disponibles ({modules.length})
            </h3>
            {catalogQuery.data?.scopeLabel && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Périmètre actif : {catalogQuery.data.scopeLabel}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={selectAll}
              disabled={modules.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Tout cocher
            </button>
            <button
              type="button"
              onClick={selectNone}
              disabled={selectedModules.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
            >
              <Square className="w-3.5 h-3.5" />
              Tout décocher
            </button>
          </div>
        </div>

        {catalogQuery.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={6} cols={3} />
          </div>
        ) : catalogQuery.isError ? (
          <div className="p-4">
            <ErrorBanner
              message={
                catalogQuery.error instanceof ApiClientError
                  ? catalogQuery.error.message
                  : 'Impossible de charger la liste des modules archivables.'
              }
              onRetry={() => catalogQuery.refetch()}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px md:bg-slate-200 md:dark:bg-slate-800">
            {modules.map((mod) => {
              const checked = selectedModules.includes(mod.key);
              return (
                <label
                  key={mod.key}
                  className={`flex items-start gap-3 p-4 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                    checked ? 'bg-indigo-50/30 dark:bg-indigo-950/20' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleModule(mod.key)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {mod.label}
                      </span>
                      <span className="text-xs font-mono font-medium text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                        {mod.count}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {mod.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {/* Action bar */}
        <div className="px-4 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Les mots de passe et clés secrètes ne sont jamais inclus dans les archives exportées.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => setPreviewOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              Aperçu &amp; Imprimer (PDF)
            </button>
            <button
              type="button"
              disabled={selectedCount === 0 || generating}
              onClick={() => void handleGenerateArchive()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              {generating ? 'Génération en cours…' : 'Générer l’archive'}
            </button>
          </div>
        </div>
      </div>

      <PdfPreviewModal
        open={previewOpen}
        title="Aperçu de l’archive consolidée (PDF)"
        endpointPath={previewOpen ? previewEndpoint : null}
        filename={`academia-archive-complete-${dateTag}.pdf`}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
