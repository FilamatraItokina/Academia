import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Database,
  Download,
  FileCode2,
  HardDrive,
  ImagePlus,
  KeyRound,
  Network,
  RefreshCw,
  Save,
  Server,
  Trash2,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AcademiaLogo } from '../../components/brand/AcademiaLogo.tsx';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  applyDesktopServerConfig,
  checkPortAvailable,
  getDesktopConfig,
  getDesktopInfo,
  isDesktop,
  saveBinaryFile,
  testRemoteServer,
  type DesktopConfig,
  type DesktopInfo,
  type DesktopMode,
} from '../../lib/desktop.ts';
import { apiFetch, apiFetchBlob, ApiClientError, persistSessionToken } from '../../services/apiClient.ts';
import type { SchoolSettings } from '../../types/api.ts';
import { fileToResizedIconDataUrl } from '../../utils/imageUpload.ts';
import { ArchivesPanel } from './ArchivesPanel.tsx';
import { ResultSnapshotsPanel } from './ResultSnapshotsPanel.tsx';
import { TechnicalCategoriesPanel } from './TechnicalCategoriesPanel.tsx';

const settingsFormSchema = z.object({
  schoolName: z.string().trim().min(2, 'Nom de l’établissement requis.').max(140),
  schoolType: z.enum(['COLLEGE', 'LYCEE', 'LYCEE_COLLEGE']),
  academicSystem: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']),
  gradingScale: z.number().int().min(10).max(100),
  currency: z.string().trim().min(3).max(6),
  address: z.string().trim().max(250),
  phone: z.string().trim().max(40),
  email: z.union([z.string().trim().email('Adresse e-mail invalide.'), z.literal('')]),
  prefectName: z.string().trim().max(120),
  prefectTitle: z.string().trim().min(2, 'Intitulé requis.').max(80),
  schoolSlogan: z.string().trim().max(180),
  headerSubtitle: z.string().trim().max(180),
});

type SettingsFormValues = z.infer<typeof settingsFormSchema>;

interface OpenApiResponse {
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, { summary?: string; tags?: string[] }>>;
}

export function SettingsPage() {
  const { hasPermission, isSchoolSession, school, updateSchoolBranding } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission('settings:manage');
  const inDesktop = isDesktop();

  const [activeTab, setActiveTab] = useState<'general' | 'pedagogical' | 'archives' | 'sync' | 'openapi'>('general');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);

  // School app branding (appName + appIconUrl)
  const [brandingName, setBrandingName] = useState(school?.appName || school?.name || '');
  const [brandingIconUrl, setBrandingIconUrl] = useState(school?.appIconUrl || '');
  const [brandingBusy, setBrandingBusy] = useState(false);
  const [brandingFeedback, setBrandingFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setBrandingName(school?.appName || school?.name || '');
    setBrandingIconUrl(school?.appIconUrl || '');
  }, [school?.appIconUrl, school?.appName, school?.name]);

  // Desktop server & LAN config
  const [desktopCfg, setDesktopCfg] = useState<DesktopConfig | null>(null);
  const [serverMode, setServerMode] = useState<DesktopMode>('local');
  const [portInput, setPortInput] = useState('3000');
  const [shareOnLan, setShareOnLan] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [remoteStatus, setRemoteStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [askOnStartup, setAskOnStartup] = useState(true);
  const [portStatus, setPortStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [serverBusy, setServerBusy] = useState(false);
  const [serverFeedback, setServerFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // School password rotation
  const [currentSchoolPassword, setCurrentSchoolPassword] = useState('');
  const [newSchoolPassword, setNewSchoolPassword] = useState('');
  const [confirmSchoolPassword, setConfirmSchoolPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SchoolSettings>('/settings'),
  });

  const runtimeInfoQuery = useQuery({
    queryKey: ['settings-runtime-info'],
    queryFn: () =>
      apiFetch<{ engine: string; isDesktopElectron: boolean; localSinglePcMode: boolean }>(
        '/settings/runtime-info'
      ),
  });

  useEffect(() => {
    void getDesktopInfo().then((info) => {
      if (info) setDesktopInfo(info);
    });
    if (inDesktop) {
      void getDesktopConfig().then((cfg) => {
        if (cfg) {
          setDesktopCfg(cfg);
          setServerMode(cfg.mode === 'lan' ? 'lan' : 'local');
          setPortInput(String(cfg.port));
          setShareOnLan(Boolean(cfg.shareOnLan));
          setRemoteUrlInput(cfg.remoteUrl || '');
          setAskOnStartup(cfg.askPortOnStartup);
        }
      });
    }
  }, [inDesktop]);

  const openApiQuery = useQuery({
    queryKey: ['openapi-spec'],
    queryFn: () => apiFetch<OpenApiResponse>('/docs/openapi.json'),
    enabled: activeTab === 'openapi',
  });

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: {
      schoolName: 'Lycée Académia',
      schoolType: 'LYCEE_COLLEGE',
      academicSystem: 'TRIMESTER',
      gradingScale: 20,
      currency: 'EUR',
      address: '',
      phone: '',
      email: '',
      prefectName: '',
      prefectTitle: 'Préfet d’études',
      schoolSlogan: '',
      headerSubtitle: '',
    },
  });

  useEffect(() => {
    if (settingsQuery.data) {
      form.reset({
        schoolName: settingsQuery.data.schoolName,
        schoolType: settingsQuery.data.schoolType,
        academicSystem: settingsQuery.data.academicSystem,
        gradingScale: settingsQuery.data.gradingScale,
        currency: settingsQuery.data.currency,
        address: settingsQuery.data.address,
        phone: settingsQuery.data.phone,
        email: settingsQuery.data.email,
        prefectName: settingsQuery.data.prefectName ?? '',
        prefectTitle: settingsQuery.data.prefectTitle || 'Préfet d’études',
        schoolSlogan: settingsQuery.data.schoolSlogan ?? '',
        headerSubtitle: settingsQuery.data.headerSubtitle ?? '',
      });
    }
  }, [settingsQuery.data, form]);

  const saveMutation = useMutation({
    mutationFn: (values: SettingsFormValues) =>
      apiFetch<SchoolSettings>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(values),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      setFeedback({
        type: 'success',
        text: 'Les paramètres de l’établissement ont été enregistrés.',
      });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.',
      });
    },
  });

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Paramètres de l’établissement</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Identité, découpage des périodes académiques, barème de notation et documentation API.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md overflow-x-auto no-scrollbar max-w-full shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab('general')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'general'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Général
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pedagogical')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'pedagogical'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Configuration pédagogique
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('archives')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'archives'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Archives &amp; Exports
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'sync'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Serveur maître
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('openapi')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'openapi'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Documentation API
            </button>
          </div>
        </div>

        {feedback && activeTab === 'general' && (
          <div
            className={`px-4 py-3 rounded-lg border text-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {activeTab === 'general' && (
          settingsQuery.isLoading ? (
            <TableSkeleton rows={4} cols={2} />
          ) : settingsQuery.isError ? (
            <ErrorBanner
              message="Impossible de charger la configuration de l’établissement."
              onRetry={() => settingsQuery.refetch()}
            />
          ) : (
            <form
              onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom officiel de l’établissement
                  </label>
                  <input
                    type="text"
                    disabled={!canManage}
                    {...form.register('schoolName')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {form.formState.errors.schoolName && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {form.formState.errors.schoolName.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Type d’établissement
                  </label>
                  <select
                    disabled={!canManage}
                    {...form.register('schoolType')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="COLLEGE">Collège</option>
                    <option value="LYCEE">Lycée</option>
                    <option value="LYCEE_COLLEGE">Collège & Lycée</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Système de périodes scolaires
                  </label>
                  <select
                    disabled={!canManage}
                    {...form.register('academicSystem')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="TRIMESTER">Trimestres (3 périodes / an)</option>
                    <option value="SEMESTER">Semestres (2 périodes / an)</option>
                    <option value="BIMESTER">Bimestres (périodes de 2 mois)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Barème par défaut
                    </label>
                    <input
                      type="number"
                      disabled={!canManage}
                      {...form.register('gradingScale', { valueAsNumber: true })}
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono tabular-nums bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Devise (ISO)
                    </label>
                    <input
                      type="text"
                      disabled={!canManage}
                      {...form.register('currency')}
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono uppercase bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    E-mail administratif
                  </label>
                  <input
                    type="email"
                    disabled={!canManage}
                    {...form.register('email')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {form.formState.errors.email && (
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {form.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Téléphone
                  </label>
                  <input
                    type="text"
                    disabled={!canManage}
                    {...form.register('phone')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Adresse postale
                  </label>
                  <input
                    type="text"
                    disabled={!canManage}
                    {...form.register('address')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="md:col-span-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                    Signataire du bulletin (Préfet d’études)
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Fonction imprimée
                      </label>
                      <input
                        type="text"
                        disabled={!canManage}
                        placeholder="Préfet d’études"
                        {...form.register('prefectTitle')}
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nom complet imprimé au-dessus de la case de signature
                      </label>
                      <input
                        type="text"
                        disabled={!canManage}
                        placeholder="ex: M. Jean Rakoto"
                        {...form.register('prefectName')}
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Slogan / Devise de l’établissement (en-tête des bulletins)
                      </label>
                      <input
                        type="text"
                        disabled={!canManage}
                        placeholder="ex: Discipline · Travail · Excellence"
                        {...form.register('schoolSlogan')}
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Sous-titre d’en-tête officiel
                      </label>
                      <input
                        type="text"
                        disabled={!canManage}
                        placeholder="ex: Ministère de l’Éducation Nationale"
                        {...form.register('headerSubtitle')}
                        className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Le titulaire de classe se définit individuellement dans le module Classes.
                  </p>
                </div>
              </div>

              {canManage && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                  <button
                    type="submit"
                    disabled={saveMutation.isPending}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 w-full sm:w-auto text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    {saveMutation.isPending ? 'Enregistrement...' : 'Enregistrer les paramètres'}
                  </button>
                </div>
              )}
            </form>
          )
        )}

        {activeTab === 'general' && !settingsQuery.isLoading && !settingsQuery.isError && (
          <ResultSnapshotsPanel canManage={canManage} />
        )}

        {activeTab === 'pedagogical' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-slate-900 sm:p-6">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Organisation pédagogique
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Gérez les filières du cycle technique utilisées lors de la configuration des niveaux et des classes.
                Les niveaux et les séries se configurent dans le module Classes.
              </p>
            </div>
            <TechnicalCategoriesPanel canManage={canManage} />
          </div>
        )}

        {activeTab === 'general' && !settingsQuery.isLoading && !settingsQuery.isError && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                {desktopInfo ? (
                  <HardDrive className="w-5 h-5" />
                ) : (
                  <Database className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Base de données SQLite &amp; Sauvegarde locale
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Moteur actif :{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {runtimeInfoQuery.data?.engine?.toUpperCase() || 'SQLITE'} (WAL)
                  </span>
                  {desktopInfo ? ` · Logiciel bureau v${desktopInfo.version}` : ''}
                </p>
                {desktopInfo?.dbPath && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                    Fichier local : {desktopInfo.dbPath}
                  </p>
                )}
              </div>
            </div>

            {canManage && (
              <button
                type="button"
                disabled={backingUp}
                onClick={async () => {
                  setBackingUp(true);
                  setFeedback(null);
                  try {
                    const blob = await apiFetchBlob('/settings/database-backup');
                    const filename = `academia-backup-${new Date().toISOString().slice(0, 10)}.db`;
                    const saved = await saveBinaryFile(blob, filename);
                    if (saved) {
                      setFeedback({
                        type: 'success',
                        text: 'Sauvegarde SQLite exportée avec succès.',
                      });
                    }
                  } catch (err) {
                    setFeedback({
                      type: 'error',
                      text:
                        err instanceof ApiClientError
                          ? err.message
                          : 'Impossible d’exporter la sauvegarde SQLite.',
                    });
                  } finally {
                    setBackingUp(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                {backingUp ? 'Export en cours...' : 'Exporter sauvegarde (.db)'}
              </button>
            )}
          </div>
        )}

        {activeTab === 'general' && !settingsQuery.isLoading && !settingsQuery.isError && isSchoolSession && canManage && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Identité de l’application (Nom &amp; Icône)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Personnalisez le nom et l’icône affichés dans l’interface, l’onglet du navigateur
                  et la fenêtre desktop pour cette école.
                </p>
              </div>
              <div className="px-3 py-2 rounded-lg bg-[#11151D] border border-white/10 shrink-0 self-start sm:self-auto">
                <AcademiaLogo
                  size="md"
                  subtitle="Aperçu"
                  tone="dark-surface"
                  appName={brandingName.trim() || school?.name || 'Académia'}
                  appIconUrl={brandingIconUrl}
                />
              </div>
            </div>

            {brandingFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-md border text-xs ${
                  brandingFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
                }`}
              >
                {brandingFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom affiché de l’application
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={brandingName}
                  onChange={(e) => setBrandingName(e.target.value)}
                  placeholder={school?.name || 'Académia'}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md cursor-pointer whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{brandingIconUrl ? 'Remplacer l’icône' : 'Importer une icône'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setBrandingFeedback(null);
                      try {
                        const dataUrl = await fileToResizedIconDataUrl(file);
                        setBrandingIconUrl(dataUrl);
                      } catch (err) {
                        setBrandingFeedback({
                          type: 'error',
                          text: err instanceof Error ? err.message : 'Image invalide.',
                        });
                      }
                    }}
                    className="sr-only"
                  />
                </label>

                {brandingIconUrl && (
                  <button
                    type="button"
                    onClick={() => setBrandingIconUrl('')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Réinitialiser l’icône
                  </button>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                disabled={brandingBusy}
                onClick={async () => {
                  setBrandingFeedback(null);
                  setBrandingBusy(true);
                  try {
                    await updateSchoolBranding({
                      appName: brandingName.trim(),
                      appIconUrl: brandingIconUrl,
                    });
                    setBrandingFeedback({
                      type: 'success',
                      text: 'Le nom et l’icône de l’application ont été mis à jour.',
                    });
                  } catch (err) {
                    setBrandingFeedback({
                      type: 'error',
                      text:
                        err instanceof ApiClientError
                          ? err.message
                          : 'Impossible d’enregistrer l’identité de l’application.',
                    });
                  } finally {
                    setBrandingBusy(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {brandingBusy ? 'Enregistrement...' : 'Enregistrer l’apparence'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'general' && !settingsQuery.isLoading && !settingsQuery.isError && inDesktop && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Serveur &amp; Réseau local (Version Bureau)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {desktopCfg?.mode === 'lan' ? (
                    <>
                      Connecté au serveur de l’école :{' '}
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {desktopCfg.remoteUrl}
                      </span>
                    </>
                  ) : (
                    <>
                      Port local actif :{' '}
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {desktopCfg?.activePort ?? desktopInfo?.activePort ?? 3000}
                      </span>
                      {desktopCfg?.shareOnLan
                        ? ' · Partagé sur le réseau local (LAN)'
                        : ' · Mode local hors ligne (ce PC uniquement)'}
                    </>
                  )}
                </p>
              </div>
            </div>

            {serverFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-md border text-xs ${
                  serverFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
                }`}
              >
                {serverFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 max-w-lg">
              <button
                type="button"
                onClick={() => {
                  setServerMode('local');
                  setServerFeedback(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  serverMode === 'local'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                Serveur local (ce PC)
              </button>
              <button
                type="button"
                onClick={() => {
                  setServerMode('lan');
                  setServerFeedback(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  serverMode === 'lan'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Network className="w-3.5 h-3.5" />
                Serveur de l’école (LAN)
              </button>
            </div>

            {serverMode === 'local' ? (
              <div className="space-y-4 max-w-lg">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Port du serveur local (0 = automatique, ou 1024–65535)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={65535}
                      value={portInput}
                      onChange={(e) => {
                        setPortInput(e.target.value);
                        setPortStatus(null);
                      }}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const numeric = Number(portInput);
                        if (!Number.isInteger(numeric) || (numeric !== 0 && (numeric < 1024 || numeric > 65535))) {
                          setPortStatus({ ok: false, text: 'Choisissez 0 ou un entier entre 1024 et 65535.' });
                          return;
                        }
                        if (desktopCfg && desktopCfg.mode === 'local' && numeric === desktopCfg.activePort) {
                          setPortStatus({ ok: true, text: `Déjà utilisé par Académia (port ${numeric}).` });
                          return;
                        }
                        const res = await checkPortAvailable(numeric, shareOnLan);
                        setPortStatus({
                          ok: res.available,
                          text: res.available
                            ? numeric === 0
                              ? 'Attribution automatique disponible.'
                              : `Le port ${numeric} est libre.`
                            : res.reason || 'Port indisponible.',
                        });
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      Vérifier
                    </button>
                  </div>
                  {portStatus && (
                    <p className={`mt-1 text-xs ${portStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {portStatus.text}
                    </p>
                  )}
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shareOnLan}
                    onChange={(e) => setShareOnLan(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      Partager cette base sur le réseau local (LAN)
                    </strong>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Permet aux autres ordinateurs de l’école (Desktop ou navigateur) de travailler en temps réel sur les mêmes données.
                    </span>
                  </span>
                </label>

                {shareOnLan && (desktopCfg?.lanUrls?.length ?? 0) > 0 && (
                  <div className="rounded-md bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 p-3 space-y-1.5">
                    <p className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                      Adresse à saisir sur les autres PC de l’école :
                    </p>
                    {desktopCfg!.lanUrls.map((url) => (
                      <div key={url} className="flex items-center justify-between gap-2">
                        <code className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100">
                          {url}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(url);
                              setServerFeedback({ type: 'success', text: `Adresse copiée : ${url}` });
                            } catch {
                              setServerFeedback({ type: 'error', text: 'Impossible de copier l’adresse.' });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-800 dark:text-indigo-200 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copier
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 max-w-lg">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Adresse du serveur Académia de l’école
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={remoteUrlInput}
                      onChange={(e) => {
                        setRemoteUrlInput(e.target.value);
                        setRemoteStatus(null);
                      }}
                      placeholder="http://192.168.1.25:3000"
                      className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setRemoteStatus(null);
                        const res = await testRemoteServer(remoteUrlInput);
                        if (res.ok && res.url) {
                          setRemoteUrlInput(res.url);
                          setRemoteStatus({ ok: true, text: `Serveur Académia joignable : ${res.url}` });
                        } else {
                          setRemoteStatus({ ok: false, text: res.error || 'Serveur inaccessible.' });
                        }
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      Tester
                    </button>
                  </div>
                  {remoteStatus && (
                    <p className={`mt-1 text-xs ${remoteStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {remoteStatus.text}
                    </p>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  En mode client LAN, ce PC partage instantanément la base centrale du serveur de l’école sans créer de doublon local. Vous devrez vous reconnecter après changement de serveur.
                </p>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={askOnStartup}
                onChange={(e) => setAskOnStartup(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Afficher le choix du mode et du port avant chaque démarrage d’Académia</span>
            </label>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                disabled={serverBusy}
                onClick={async () => {
                  setServerFeedback(null);
                  const numeric = Number(portInput);
                  if (
                    serverMode === 'local' &&
                    (!Number.isInteger(numeric) || (numeric !== 0 && (numeric < 1024 || numeric > 65535)))
                  ) {
                    setServerFeedback({
                      type: 'error',
                      text: 'Port invalide : choisissez 0 (automatique) ou un entier entre 1024 et 65535.',
                    });
                    return;
                  }
                  if (serverMode === 'lan' && !remoteUrlInput.trim()) {
                    setServerFeedback({
                      type: 'error',
                      text: 'Veuillez saisir l’adresse du serveur de l’école.',
                    });
                    return;
                  }
                  setServerBusy(true);
                  try {
                    const result = await applyDesktopServerConfig({
                      mode: serverMode,
                      port: numeric,
                      shareOnLan: serverMode === 'local' ? shareOnLan : false,
                      remoteUrl: serverMode === 'lan' ? remoteUrlInput.trim() : desktopCfg?.remoteUrl ?? '',
                      askPortOnStartup: askOnStartup,
                    });
                    if (!result.ok) {
                      setServerFeedback({
                        type: 'error',
                        text: result.error || 'Impossible d’appliquer la configuration réseau.',
                      });
                    } else {
                      const refreshed = await getDesktopConfig();
                      if (refreshed) setDesktopCfg(refreshed);
                      setServerFeedback({
                        type: 'success',
                        text:
                          result.message ||
                          (result.mode === 'lan'
                            ? `Connecté au serveur de l’école (${result.url}).`
                            : `Serveur local actif sur le port ${result.port}${shareOnLan ? ' (partagé sur le LAN)' : ''}.`),
                      });
                    }
                  } catch (err) {
                    setServerFeedback({
                      type: 'error',
                      text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du serveur.',
                    });
                  } finally {
                    setServerBusy(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${serverBusy ? 'animate-spin' : ''}`} />
                {serverBusy
                  ? 'Application en cours...'
                  : serverMode === 'lan'
                  ? 'Enregistrer et se connecter'
                  : 'Enregistrer et redémarrer le serveur'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'general' && !settingsQuery.isLoading && !settingsQuery.isError && isSchoolSession && canManage && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Mot de passe de mon compte
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Compte connecté :{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {school?.name ? `${school.name}` : 'Session active'}
                  </span>
                </p>
              </div>
            </div>

            {passwordFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-md border text-xs ${
                  passwordFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
                }`}
              >
                {passwordFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mot de passe actuel
                </label>
                <input
                  type="password"
                  value={currentSchoolPassword}
                  onChange={(e) => setCurrentSchoolPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nouveau mot de passe (min. 10)
                </label>
                <input
                  type="password"
                  value={newSchoolPassword}
                  onChange={(e) => setNewSchoolPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirmer le nouveau
                </label>
                <input
                  type="password"
                  value={confirmSchoolPassword}
                  onChange={(e) => setConfirmSchoolPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                disabled={passwordBusy}
                onClick={async () => {
                  setPasswordFeedback(null);
                  if (!currentSchoolPassword || newSchoolPassword.length < 10) {
                    setPasswordFeedback({
                      type: 'error',
                      text: 'Renseignez le mot de passe actuel et un nouveau mot de passe d’au moins 10 caractères.',
                    });
                    return;
                  }
                  if (newSchoolPassword !== confirmSchoolPassword) {
                    setPasswordFeedback({
                      type: 'error',
                      text: 'Les deux nouveaux mots de passe ne correspondent pas.',
                    });
                    return;
                  }
                  setPasswordBusy(true);
                  try {
                    const updated = await apiFetch<{ token: string }>('/auth/change-password', {
                      method: 'POST',
                      body: JSON.stringify({
                        currentPassword: currentSchoolPassword,
                        newPassword: newSchoolPassword,
                      }),
                    });
                    if (updated?.token) {
                      await persistSessionToken(updated.token);
                    }
                    setCurrentSchoolPassword('');
                    setNewSchoolPassword('');
                    setConfirmSchoolPassword('');
                    setPasswordFeedback({
                      type: 'success',
                      text: 'Votre mot de passe a été mis à jour. Les autres sessions actives ont été révoquées.',
                    });
                  } catch (err) {
                    setPasswordFeedback({
                      type: 'error',
                      text: err instanceof ApiClientError ? err.message : 'Impossible de modifier le mot de passe.',
                    });
                  } finally {
                    setPasswordBusy(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {passwordBusy ? 'Mise à jour...' : 'Mettre à jour le mot de passe'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'archives' && <ArchivesPanel />}

        {activeTab === 'sync' && canManage && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Serveur maître de l’établissement
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {inDesktop && desktopCfg?.mode === 'lan'
                    ? 'Ce poste est connecté directement au serveur central. Les modifications autorisées sont enregistrées sur ce serveur.'
                    : inDesktop && desktopCfg?.shareOnLan
                      ? 'Ce PC héberge le serveur maître partagé sur le réseau local. Les postes clients travaillent sur les mêmes données.'
                      : inDesktop
                        ? 'Cette installation utilise le serveur et la base de données de ce PC.'
                        : 'Cette interface utilise directement le serveur qui l’héberge; il est la source de référence des données.'}
                </p>
              </div>
            </div>

            <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <p className="text-xs text-slate-700 dark:text-slate-300">
                <strong>Adresse active :</strong>{' '}
                <code className="font-mono break-all">
                  {inDesktop
                    ? desktopCfg?.mode === 'lan'
                      ? desktopCfg.remoteUrl || desktopCfg.backendUrl
                      : desktopCfg?.backendUrl || 'Serveur local'
                    : typeof window !== 'undefined'
                      ? window.location.origin
                      : 'Serveur central'}
                </code>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Les données des écrans actifs se rafraîchissent chaque minute au premier plan, puis au retour au premier plan ou après une reconnexion.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Il n’y a pas de copie PC à fusionner ni de transfert différé : les changements sont envoyés directement au serveur maître selon les droits du compte.
              </p>
              <button
                type="button"
                onClick={() => void queryClient.refetchQueries({ type: 'active' })}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Actualiser maintenant
              </button>
            </div>
          </section>
        )}

        {activeTab === 'openapi' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-start sm:items-center gap-2.5">
                <FileCode2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Spécification OpenAPI 3.0 (/api/v1)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Endpoints REST actifs et schémas de sécurité Bearer JWT
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const blob = await apiFetchBlob('/docs/openapi.json');
                    await saveBinaryFile(blob, 'academia-openapi.json');
                  } catch {
                    setFeedback({
                      type: 'error',
                      text: 'Impossible de télécharger la spécification OpenAPI.',
                    });
                  }
                }}
                className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 sm:p-0 min-h-[40px] sm:min-h-0 rounded-md sm:rounded-none border border-slate-200 dark:border-slate-700 sm:border-0 text-xs font-mono text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Télécharger openapi.json
              </button>
            </div>

            {openApiQuery.isLoading ? (
              <TableSkeleton rows={5} cols={3} />
            ) : openApiQuery.data ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {Object.entries(openApiQuery.data.paths).map(([path, methods]) =>
                  Object.entries(methods).map(([method, meta]) => (
                    <div
                      key={`${method}-${path}`}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4"
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <span className="text-xs font-mono font-semibold uppercase text-indigo-700 dark:text-indigo-300 w-14 shrink-0">
                          {method}
                        </span>
                        <span className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all sm:truncate">
                          /api/v1{path}
                        </span>
                      </div>
                      <span className="text-xs text-slate-600 dark:text-slate-400 sm:text-right">{meta.summary}</span>
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
