import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Download, FileCode2, HardDrive, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { getDesktopInfo, saveBinaryFile, type DesktopInfo } from '../../lib/desktop.ts';
import { apiFetch, apiFetchBlob, ApiClientError } from '../../services/apiClient.ts';
import type { SchoolSettings } from '../../types/api.ts';

const settingsFormSchema = z.object({
  schoolName: z.string().trim().min(2, 'Nom de l’établissement requis.').max(140),
  schoolType: z.enum(['COLLEGE', 'LYCEE', 'LYCEE_COLLEGE']),
  academicSystem: z.enum(['TRIMESTER', 'SEMESTER']),
  gradingScale: z.number().int().min(10).max(100),
  currency: z.string().trim().min(3).max(6),
  address: z.string().trim().max(250),
  phone: z.string().trim().max(40),
  email: z.union([z.string().trim().email('Adresse e-mail invalide.'), z.literal('')]),
});

type SettingsFormValues = z.infer<typeof settingsFormSchema>;

interface OpenApiResponse {
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, { summary?: string; tags?: string[] }>>;
}

export function SettingsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission('settings:manage');

  const [activeTab, setActiveTab] = useState<'general' | 'openapi'>('general');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);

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
  }, []);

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
              Configuration générale
            </button>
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

        {activeTab !== 'general' && (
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
