import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Database, Download, FileCode2, HardDrive, Moon, Palette, Save, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorBanner,
  FormField,
  FormSection,
  Input,
  Select,
  TableSkeleton,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { PALETTE_OPTIONS, useTheme } from '../../context/ThemeContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { getDesktopInfo, saveBinaryFile, type DesktopInfo } from '../../lib/tauri.ts';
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
  const { theme, setTheme, palette, setPalette, isDark } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canManage = hasPermission('settings:manage');

  const [activeTab, setActiveTab] = useState<'general' | 'openapi'>('general');
  const [backingUp, setBackingUp] = useState(false);
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SchoolSettings>('/settings'),
  });

  const runtimeInfoQuery = useQuery({
    queryKey: ['settings-runtime-info'],
    queryFn: () =>
      apiFetch<{ engine: string; isDesktopTauri: boolean; localSinglePcMode: boolean }>(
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
      toast.success('Les paramètres de l’établissement ont été enregistrés.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  return (
    <AppLayout
      title="Paramètres de l’établissement"
      subtitle="Identité, découpage académique, palette visuelle, sauvegarde SQLite et API"
      actions={
        <div className="flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'general'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            Configuration générale
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('openapi')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'openapi'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            Documentation API
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {activeTab === 'general' &&
          (settingsQuery.isLoading ? (
            <TableSkeleton rows={4} cols={2} />
          ) : settingsQuery.isError ? (
            <ErrorBanner
              message="Impossible de charger la configuration de l’établissement."
              onRetry={() => settingsQuery.refetch()}
            />
          ) : (
            <>
              <Card>
                <CardContent className="p-5 sm:p-6">
                  <form
                    onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
                    className="space-y-6"
                  >
                    <FormSection
                      title="Identité & Système scolaire"
                      description="Ces informations figurent sur les bulletins officiels et l’en-tête de l’application."
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                        <FormField
                          label="Nom officiel de l’établissement"
                          required
                          htmlFor="set-schoolName"
                          error={form.formState.errors.schoolName?.message}
                        >
                          <Input
                            id="set-schoolName"
                            type="text"
                            disabled={!canManage}
                            hasError={Boolean(form.formState.errors.schoolName)}
                            {...form.register('schoolName')}
                          />
                        </FormField>

                        <FormField label="Type d’établissement" htmlFor="set-schoolType">
                          <Select
                            id="set-schoolType"
                            disabled={!canManage}
                            {...form.register('schoolType')}
                          >
                            <option value="COLLEGE">Collège</option>
                            <option value="LYCEE">Lycée</option>
                            <option value="LYCEE_COLLEGE">Collège &amp; Lycée</option>
                          </Select>
                        </FormField>

                        <FormField label="Système de périodes scolaires" htmlFor="set-system">
                          <Select
                            id="set-system"
                            disabled={!canManage}
                            {...form.register('academicSystem')}
                          >
                            <option value="TRIMESTER">Trimestres (3 périodes / an)</option>
                            <option value="SEMESTER">Semestres (2 périodes / an)</option>
                          </Select>
                        </FormField>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField label="Barème par défaut" htmlFor="set-scale">
                            <Input
                              id="set-scale"
                              type="number"
                              disabled={!canManage}
                              className="font-mono tabular-nums"
                              {...form.register('gradingScale', { valueAsNumber: true })}
                            />
                          </FormField>

                          <FormField label="Devise (ISO)" htmlFor="set-currency">
                            <Input
                              id="set-currency"
                              type="text"
                              disabled={!canManage}
                              className="font-mono uppercase"
                              {...form.register('currency')}
                            />
                          </FormField>
                        </div>
                      </div>
                    </FormSection>

                    <FormSection
                      title="Coordonnées administratives"
                      description="Adresse, téléphone et courriel de contact de l’établissement."
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                        <FormField
                          label="E-mail administratif"
                          htmlFor="set-email"
                          error={form.formState.errors.email?.message}
                        >
                          <Input
                            id="set-email"
                            type="email"
                            disabled={!canManage}
                            hasError={Boolean(form.formState.errors.email)}
                            {...form.register('email')}
                          />
                        </FormField>

                        <FormField label="Téléphone" htmlFor="set-phone">
                          <Input
                            id="set-phone"
                            type="text"
                            disabled={!canManage}
                            {...form.register('phone')}
                          />
                        </FormField>

                        <div className="md:col-span-2">
                          <FormField label="Adresse postale" htmlFor="set-address">
                            <Input
                              id="set-address"
                              type="text"
                              disabled={!canManage}
                              {...form.register('address')}
                            />
                          </FormField>
                        </div>
                      </div>
                    </FormSection>

                    {canManage && (
                      <div className="pt-4 border-t border-[var(--ui-border-subtle)] flex justify-end">
                        <Button
                          type="submit"
                          variant="primary"
                          loading={saveMutation.isPending}
                          leftIcon={<Save className="w-4 h-4" />}
                          className="w-full sm:w-auto"
                        >
                          Enregistrer les paramètres
                        </Button>
                      </div>
                    )}
                  </form>
                </CardContent>
              </Card>

              {/* Appearance & Theme Settings */}
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Palette className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <CardTitle>Interface &amp; Thème visuel</CardTitle>
                  </div>
                  <CardDescription>
                    Sélectionnez le thème et la palette colorimétrique utilisés sur ce poste.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={theme === 'light' ? 'primary' : 'secondary'}
                      size="sm"
                      leftIcon={<Sun className="w-3.5 h-3.5" />}
                      onClick={() => setTheme('light')}
                    >
                      Mode clair
                    </Button>
                    <Button
                      variant={theme === 'dark' ? 'primary' : 'secondary'}
                      size="sm"
                      leftIcon={<Moon className="w-3.5 h-3.5" />}
                      onClick={() => setTheme('dark')}
                    >
                      Mode sombre
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {PALETTE_OPTIONS.map((opt) => {
                      const active = palette === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setPalette(opt.key)}
                          className={`flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600'
                              : 'bg-[var(--ui-surface)] border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-black/10 dark:ring-white/15"
                              style={{ backgroundColor: isDark ? opt.darkSwatch : opt.swatch }}
                              aria-hidden="true"
                            />
                            <span className="text-xs font-semibold text-[var(--ui-text)] truncate">
                              {opt.label}
                            </span>
                          </div>
                          {active && (
                            <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* SQLite Backup Card */}
              <Card className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                    {desktopInfo ? (
                      <HardDrive className="w-5 h-5" />
                    ) : (
                      <Database className="w-5 h-5" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-[var(--ui-text)]">
                      Base de données SQLite &amp; Sauvegarde locale
                    </h2>
                    <p className="text-xs text-[var(--ui-text-secondary)]">
                      Moteur actif :{' '}
                      <span className="font-mono font-semibold text-[var(--ui-text)]">
                        {runtimeInfoQuery.data?.engine?.toUpperCase() || 'SQLITE'} (WAL)
                      </span>
                      {desktopInfo ? ` · Logiciel bureau v${desktopInfo.version}` : ''}
                    </p>
                    {desktopInfo?.dbPath && (
                      <p className="text-[11px] font-mono text-[var(--ui-text-secondary)] break-all">
                        Fichier local : {desktopInfo.dbPath}
                      </p>
                    )}
                  </div>
                </div>

                {canManage && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={backingUp}
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={async () => {
                      setBackingUp(true);
                      try {
                        const blob = await apiFetchBlob('/settings/database-backup');
                        const filename = `academia-backup-${new Date().toISOString().slice(0, 10)}.db`;
                        const saved = await saveBinaryFile(blob, filename);
                        if (saved) {
                          toast.success('Sauvegarde SQLite exportée avec succès.');
                        }
                      } catch (err) {
                        toast.error(
                          err instanceof ApiClientError
                            ? err.message
                            : 'Impossible d’exporter la sauvegarde SQLite.'
                        );
                      } finally {
                        setBackingUp(false);
                      }
                    }}
                    className="shrink-0"
                  >
                    Exporter sauvegarde (.db)
                  </Button>
                )}
              </Card>
            </>
          ))}

        {activeTab !== 'general' && (
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-4 border-b border-[var(--ui-border-subtle)]">
              <div className="flex items-start sm:items-center gap-2.5">
                <FileCode2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <h2 className="text-sm font-semibold text-[var(--ui-text)]">
                    Spécification OpenAPI 3.0 (/api/v1)
                  </h2>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    Endpoints REST actifs et schémas de sécurité Bearer JWT
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={async () => {
                  try {
                    const blob = await apiFetchBlob('/docs/openapi.json');
                    await saveBinaryFile(blob, 'academia-openapi.json');
                    toast.success('Spécification OpenAPI téléchargée.');
                  } catch {
                    toast.error('Impossible de télécharger la spécification OpenAPI.');
                  }
                }}
              >
                Télécharger openapi.json
              </Button>
            </div>

            {openApiQuery.isLoading ? (
              <TableSkeleton rows={5} cols={3} />
            ) : openApiQuery.data ? (
              <div className="divide-y divide-[var(--ui-border-subtle)]">
                {Object.entries(openApiQuery.data.paths).map(([path, methods]) =>
                  Object.entries(methods).map(([method, meta]) => (
                    <div
                      key={`${method}-${path}`}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4"
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <Badge variant="primary" className="w-16 justify-center font-mono uppercase">
                          {method}
                        </Badge>
                        <span className="text-xs font-mono text-[var(--ui-text)] break-all sm:truncate">
                          /api/v1{path}
                        </span>
                      </div>
                      <span className="text-xs text-[var(--ui-text-secondary)] sm:text-right">
                        {meta.summary}
                      </span>
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
