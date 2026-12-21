import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Database,
  GitCompareArrows,
  HardDrive,
  LogOut,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { ConfirmModal, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';

interface SyncDiffItem {
  key: string;
  label: string;
  description: string;
  localCount: number;
  remoteCount: number;
  delta: number;
  localUpdatedAt: string | null;
  remoteUpdatedAt: string | null;
  status: 'IDENTICAL' | 'LOCAL_ONLY' | 'REMOTE_ONLY' | 'DIVERGED';
}

interface SyncDiffSummary {
  schemaCompatible: boolean;
  localSchemaSignature: string;
  remoteSchemaSignature: string;
  localGeneratedAt: string;
  remoteGeneratedAt: string;
  identicalCount: number;
  divergedCount: number;
  items: SyncDiffItem[];
}

interface SafetyBackupInfo {
  filename: string;
  reason: string;
  sizeBytes: number;
  createdAt: string;
}

interface RemoteSession {
  baseUrl: string;
  token: string;
  userEmail: string;
  schoolName: string;
}

type PendingAction =
  | {
      kind: 'sync';
      direction: 'push' | 'pull';
      mode: 'merge' | 'replace';
      groups: string[];
    }
  | {
      kind: 'restore';
      filename: string;
    };

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function statusMeta(status: SyncDiffItem['status']): { label: string; className: string } {
  switch (status) {
    case 'IDENTICAL':
      return {
        label: 'Identique',
        className: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'LOCAL_ONLY':
      return {
        label: 'PC local seul',
        className: 'text-indigo-700 dark:text-indigo-300',
      };
    case 'REMOTE_ONLY':
      return {
        label: 'Serveur seul',
        className: 'text-sky-700 dark:text-sky-300',
      };
    case 'DIVERGED':
      return {
        label: 'Modifié des deux côtés',
        className: 'text-amber-700 dark:text-amber-400 font-semibold',
      };
  }
}

export function DatabaseSyncPanel() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [remoteUrl, setRemoteUrl] = useState('');
  const [testingUrl, setTestingUrl] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Remote credentials stay strictly in component state (never persisted to localStorage)
  const [remoteEmail, setRemoteEmail] = useState('');
  const [remotePassword, setRemotePassword] = useState('');
  const [remoteSchoolId, setRemoteSchoolId] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [remoteSession, setRemoteSession] = useState<RemoteSession | null>(null);

  const [diffSummary, setDiffSummary] = useState<SyncDiffSummary | null>(null);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [checkingDiff, setCheckingDiff] = useState(false);
  const [executingAction, setExecutingAction] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const [creatingBackup, setCreatingBackup] = useState(false);

  const backupsQuery = useQuery({
    queryKey: ['sync-safety-backups'],
    queryFn: () => apiFetch<{ items: SafetyBackupInfo[] }>('/sync/backups'),
  });

  const handleTestServer = async () => {
    if (!remoteUrl.trim()) {
      setTestFeedback({ ok: false, text: 'Saisissez l’adresse du serveur (ex: http://192.168.1.25:3000).' });
      return;
    }
    setTestingUrl(true);
    setTestFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; baseUrl: string; engine: string }>(
        '/sync/remote/test',
        {
          method: 'POST',
          body: JSON.stringify({ remoteUrl: remoteUrl.trim() }),
        }
      );
      setRemoteUrl(res.baseUrl);
      setTestFeedback({
        ok: true,
        text: `Serveur Académia compatible détecté (${res.baseUrl}).`,
      });
    } catch (err) {
      setTestFeedback({
        ok: false,
        text: err instanceof ApiClientError ? err.message : 'Serveur injoignable.',
      });
    } finally {
      setTestingUrl(false);
    }
  };

  const handleRemoteLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remoteUrl.trim() || !remoteEmail.trim() || !remotePassword) {
      toast.error('Renseignez l’adresse du serveur, l’e-mail et le mot de passe.');
      return;
    }
    setLoggingIn(true);
    try {
      const schoolIdNum = remoteSchoolId.trim() ? Number(remoteSchoolId.trim()) : undefined;
      const res = await apiFetch<{
        token: string;
        school: { id: number; name: string } | null;
        user: { firstName: string; lastName: string; email: string } | null;
      }>('/sync/remote/login', {
        method: 'POST',
        body: JSON.stringify({
          remoteUrl: remoteUrl.trim(),
          email: remoteEmail.trim(),
          password: remotePassword,
          ...(schoolIdNum && Number.isInteger(schoolIdNum) && schoolIdNum > 0
            ? { schoolId: schoolIdNum }
            : {}),
        }),
      });
      setRemoteSession({
        baseUrl: remoteUrl.trim().replace(/\/+$/, ''),
        token: res.token,
        userEmail: res.user?.email || remoteEmail.trim(),
        schoolName: res.school?.name || 'Établissement distant',
      });
      setRemotePassword('');
      setDiffSummary(null);
      setSelectedGroups([]);
      toast.success('Connecté au serveur distant pour cette session.');
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de se connecter au serveur distant.'
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleDisconnect = () => {
    setRemoteSession(null);
    setDiffSummary(null);
    setSelectedGroups([]);
  };

  const handleAnalyzeDiff = async () => {
    if (!remoteSession) return;
    setCheckingDiff(true);
    try {
      const res = await apiFetch<{ diff: SyncDiffSummary }>('/sync/remote/diff', {
        method: 'POST',
        body: JSON.stringify({
          remoteUrl: remoteSession.baseUrl,
          remoteToken: remoteSession.token,
        }),
      });
      setDiffSummary(res.diff);
      const nonIdentical = res.diff.items
        .filter((item) => item.status !== 'IDENTICAL')
        .map((item) => item.key);
      setSelectedGroups(nonIdentical);
      toast.info(
        res.diff.divergedCount === 0
          ? 'Les deux bases sont déjà parfaitement synchronisées.'
          : `${res.diff.divergedCount} module(s) présentent des écarts.`
      );
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de comparer les deux bases.'
      );
    } finally {
      setCheckingDiff(false);
    }
  };

  const toggleGroup = (key: string) => {
    setSelectedGroups((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const backup = await apiFetch<SafetyBackupInfo>('/sync/backups', {
        method: 'POST',
      });
      toast.success(`Sauvegarde de sécurité créée : ${backup.filename}`);
      await backupsQuery.refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de créer la sauvegarde de sécurité.'
      );
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleConfirmPendingAction = async () => {
    if (!pendingAction) return;
    setExecutingAction(true);
    try {
      if (pendingAction.kind === 'restore') {
        await apiFetch(`/sync/backups/${encodeURIComponent(pendingAction.filename)}/restore`, {
          method: 'POST',
        });
        toast.success('Sauvegarde restaurée avec succès. Données rechargées.');
        await queryClient.invalidateQueries();
      } else {
        if (!remoteSession) return;
        const endpoint =
          pendingAction.direction === 'push' ? '/sync/remote/push' : '/sync/remote/pull';
        await apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            remoteUrl: remoteSession.baseUrl,
            remoteToken: remoteSession.token,
            mode: pendingAction.mode,
            groups: pendingAction.mode === 'merge' ? pendingAction.groups : undefined,
          }),
        });
        toast.success(
          pendingAction.direction === 'push'
            ? 'Envoi vers le serveur terminé avec sauvegarde automatique préalable.'
            : 'Récupération depuis le serveur terminée avec sauvegarde automatique préalable.'
        );
        if (pendingAction.direction === 'pull') {
          await queryClient.invalidateQueries();
        } else {
          await backupsQuery.refetch();
        }
        await handleAnalyzeDiff();
      }
      setPendingAction(null);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : 'L’opération demandée a échoué.'
      );
    } finally {
      setExecutingAction(false);
    }
  };

  const confirmCopy = (() => {
    if (!pendingAction) return null;
    if (pendingAction.kind === 'restore') {
      return {
        title: 'Restaurer cette sauvegarde ?',
        description: `La base active va être remplacée par « ${pendingAction.filename} ». Une copie de sécurité de l’état actuel sera créée automatiquement juste avant.`,
        confirmLabel: 'Restaurer maintenant',
        danger: true,
      };
    }
    const dirLabel =
      pendingAction.direction === 'push'
        ? 'le serveur distant'
        : 'ce poste (base locale)';
    if (pendingAction.mode === 'replace') {
      return {
        title: `Remplacer entièrement ${dirLabel} ?`,
        description: `Toutes les données de ${dirLabel} seront remplacées. Une sauvegarde automatique de sécurité sera enregistrée juste avant le remplacement.`,
        confirmLabel:
          pendingAction.direction === 'push'
            ? 'Envoyer et remplacer'
            : 'Récupérer et remplacer',
        danger: true,
      };
    }
    return {
      title: `Synchroniser ${pendingAction.groups.length} module(s) vers ${dirLabel} ?`,
      description: `Seuls les modules cochés seront mis à jour dans ${dirLabel}. Une sauvegarde automatique de sécurité sera créée avant toute écriture.`,
      confirmLabel:
        pendingAction.direction === 'push'
          ? 'Envoyer la sélection'
          : 'Récupérer la sélection',
      danger: false,
    };
  })();

  return (
    <div className="space-y-5">
      {/* Intro & server connection */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Server className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Synchronisation PC ↔ Serveur (LAN ou HTTPS)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Comparez votre base locale avec un serveur Académia distant (sur le réseau de l’école ou en HTTPS),
              visualisez les écarts par module, puis choisissez précisément quoi envoyer ou récupérer.
              Une sauvegarde automatique de sécurité est créée avant chaque écriture.
            </p>
          </div>
        </div>

        {/* Step 1: Server URL */}
        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <label
            htmlFor="sync-remote-url"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            1. Adresse du serveur Académia distant
          </label>
          <div className="flex flex-col sm:flex-row gap-2 max-w-2xl">
            <input
              id="sync-remote-url"
              type="text"
              disabled={remoteSession !== null}
              value={remoteUrl}
              onChange={(e) => {
                setRemoteUrl(e.target.value);
                setTestFeedback(null);
              }}
              placeholder="http://192.168.1.25:3000 ou https://ecole.exemple.org"
              className="flex-1 px-3 py-2 min-h-[40px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              disabled={testingUrl || remoteSession !== null}
              onClick={() => void handleTestServer()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingUrl ? 'animate-spin' : ''}`} />
              {testingUrl ? 'Test…' : 'Tester la connexion'}
            </button>
          </div>
          {testFeedback && (
            <p
              className={`text-xs ${
                testFeedback.ok
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {testFeedback.text}
            </p>
          )}
        </div>

        {/* Step 2: Remote login (in-memory only) */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
          {remoteSession ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-md bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Connecté au serveur : {remoteSession.schoolName}
                  </p>
                  <p className="text-emerald-800/90 dark:text-emerald-300/90 font-mono truncate">
                    {remoteSession.userEmail} · {remoteSession.baseUrl}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={checkingDiff}
                  onClick={() => void handleAnalyzeDiff()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <GitCompareArrows className={`w-3.5 h-3.5 ${checkingDiff ? 'animate-spin' : ''}`} />
                  {checkingDiff ? 'Analyse…' : 'Analyser les écarts'}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Déconnecter
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleRemoteLogin(e)} className="space-y-3">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                2. Connexion administrateur au serveur distant{' '}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  (session temporaire en mémoire uniquement)
                </span>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-w-3xl">
                <input
                  type="email"
                  autoComplete="off"
                  value={remoteEmail}
                  onChange={(e) => setRemoteEmail(e.target.value)}
                  placeholder="E-mail administrateur"
                  className="px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  type="password"
                  autoComplete="off"
                  value={remotePassword}
                  onChange={(e) => setRemotePassword(e.target.value)}
                  placeholder="Mot de passe"
                  className="px-3 py-2 min-h-[40px] sm:min-h-0 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={remoteSchoolId}
                  onChange={(e) => setRemoteSchoolId(e.target.value)}
                  placeholder="ID école (optionnel)"
                  className="px-3 py-2 min-h-[40px] sm:min-h-0 text-sm font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={loggingIn || !remoteUrl.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-50"
              >
                <Server className="w-3.5 h-3.5" />
                {loggingIn ? 'Connexion…' : 'Se connecter au serveur'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Step 3: Diff preview table */}
      {diffSummary && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Aperçu des écarts par module
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {diffSummary.identicalCount} identique(s) · {diffSummary.divergedCount} avec écart(s)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedGroups(
                    diffSummary.items.filter((i) => i.status !== 'IDENTICAL').map((i) => i.key)
                  )
                }
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
              >
                Cocher les écarts
              </button>
              <button
                type="button"
                onClick={() => setSelectedGroups([])}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
              >
                Aucun
              </button>
            </div>
          </div>

          {!diffSummary.schemaCompatible && (
            <div className="mx-4 sm:mx-6 mt-4 flex items-start gap-2.5 px-3.5 py-2.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Les versions de structure des deux bases ne correspondent pas. Mettez à jour
                l’application sur les deux postes avant d’écraser les données.
              </span>
            </div>
          )}

          <div className="overflow-x-auto mt-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 sm:pl-6 pr-2 w-10">
                    <span className="sr-only">Sélection</span>
                  </th>
                  <th className="py-2.5 px-3">Module</th>
                  <th className="py-2.5 px-3 text-right">PC local</th>
                  <th className="py-2.5 px-3 text-right">Serveur</th>
                  <th className="py-2.5 px-3 text-right">Écart</th>
                  <th className="py-2.5 pl-3 pr-4 sm:pr-6">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {diffSummary.items.map((item) => {
                  const meta = statusMeta(item.status);
                  const checked = selectedGroups.includes(item.key);
                  return (
                    <tr
                      key={item.key}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pl-4 sm:pl-6 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Sélectionner ${item.label}`}
                          onChange={() => toggleGroup(item.key)}
                          className="h-4 w-4 mt-0.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.description}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <p className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {item.localCount}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateTime(item.localUpdatedAt)}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <p className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {item.remoteCount}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateTime(item.remoteUpdatedAt)}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {item.delta > 0 ? `+${item.delta}` : item.delta}
                      </td>
                      <td className="py-3 pl-3 pr-4 sm:pr-6 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 ${meta.className}`}>
                          {item.status === 'IDENTICAL' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {item.status === 'DIVERGED' && <AlertTriangle className="w-3.5 h-3.5" />}
                          {meta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Step 4: Explicit directional sync buttons */}
          <div className="px-4 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sélection active :{' '}
                <strong className="font-mono text-slate-900 dark:text-slate-100">
                  {selectedGroups.length} module(s)
                </strong>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!diffSummary.schemaCompatible || selectedGroups.length === 0}
                  onClick={() =>
                    setPendingAction({
                      kind: 'sync',
                      direction: 'push',
                      mode: 'merge',
                      groups: selectedGroups,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  Envoyer la sélection (PC → Serveur)
                </button>
                <button
                  type="button"
                  disabled={!diffSummary.schemaCompatible || selectedGroups.length === 0}
                  onClick={() =>
                    setPendingAction({
                      kind: 'sync',
                      direction: 'pull',
                      mode: 'merge',
                      groups: selectedGroups,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  Récupérer la sélection (Serveur → PC)
                </button>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={!diffSummary.schemaCompatible}
                onClick={() =>
                  setPendingAction({
                    kind: 'sync',
                    direction: 'push',
                    mode: 'replace',
                    groups: [],
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Remplacer tout le serveur
              </button>
              <button
                type="button"
                disabled={!diffSummary.schemaCompatible}
                onClick={() =>
                  setPendingAction({
                    kind: 'sync',
                    direction: 'pull',
                    mode: 'replace',
                    groups: [],
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Remplacer tout le PC local
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 5: Safety backups */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
              <HardDrive className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sauvegardes automatiques de sécurité
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Les 10 dernières copies horodatées sont conservées sur ce poste pour revenir en arrière en cas d’erreur.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={creatingBackup}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            {creatingBackup ? 'Création…' : 'Créer une sauvegarde'}
          </button>
        </div>

        {backupsQuery.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={3} cols={3} />
          </div>
        ) : backupsQuery.isError ? (
          <div className="p-4">
            <ErrorBanner
              message="Impossible de lire la liste des sauvegardes automatiques."
              onRetry={() => backupsQuery.refetch()}
            />
          </div>
        ) : (backupsQuery.data?.items ?? []).length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Aucune sauvegarde automatique enregistrée pour le moment.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(backupsQuery.data?.items ?? []).map((backup) => (
              <div
                key={backup.filename}
                className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 break-all">
                    {backup.filename}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {formatDateTime(backup.createdAt)} · {formatBytes(backup.sizeBytes)} · Motif : {backup.reason}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({
                      kind: 'restore',
                      filename: backup.filename,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurer
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={pendingAction !== null && confirmCopy !== null}
        title={confirmCopy?.title ?? ''}
        description={confirmCopy?.description ?? ''}
        confirmLabel={confirmCopy?.confirmLabel ?? 'Confirmer'}
        danger={confirmCopy?.danger ?? false}
        isPending={executingAction}
        onConfirm={() => void handleConfirmPendingAction()}
        onCancel={() => {
          if (!executingAction) setPendingAction(null);
        }}
      />
    </div>
  );
}
