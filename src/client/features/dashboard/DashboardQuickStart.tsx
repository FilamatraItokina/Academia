import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardList,
  EyeOff,
  FileText,
  GraduationCap,
  Keyboard,
  UserCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type { AcademicYearItem, SubjectItem } from '../../types/api.ts';

interface SetupStep {
  id: string;
  label: string;
  done: boolean;
  to: string;
  detail: string;
}

export function DashboardQuickStart({
  activeYear,
  classesCount,
  studentsCount,
}: {
  activeYear?: AcademicYearItem | null;
  classesCount: number;
  studentsCount: number;
}) {
  const { hasPermission } = useAuth();
  const {
    activeClass,
    buildModuleHref,
    onboardingDismissed,
    setOnboardingDismissed,
    setShortcutsModalOpen,
  } = useWorkspace();

  const canReadSubjects = hasPermission('subjects:read');
  const subjectsQuery = useQuery({
    queryKey: ['subjects', 'onboarding-check'],
    queryFn: () => apiFetch<{ items: SubjectItem[] }>('/subjects?activeOnly=true'),
    enabled: canReadSubjects && !onboardingDismissed,
    staleTime: 60_000,
  });

  const subjectsCount = subjectsQuery.data?.items?.length ?? 0;
  const assessmentsCount = activeYear?.stats?.assessmentsCount ?? 0;
  const reportCardsCount = activeYear?.stats?.reportCardsCount ?? 0;

  const quickActions = [
    {
      id: 'roll',
      label: 'Faire l’appel du jour',
      hint: activeClass ? activeClass.name : 'Présences & retards',
      to: buildModuleHref('/attendance', { extra: { tab: 'roll' } }),
      icon: UserCheck,
      show: hasPermission('attendance:read'),
      primary: true,
    },
    {
      id: 'eval',
      label: 'Nouvelle évaluation',
      hint: 'Session multi-matières',
      to: buildModuleHref('/grades', { includeTerm: true, extra: { action: 'new' } }),
      icon: ClipboardList,
      show: hasPermission('grades:write'),
      primary: false,
    },
    {
      id: 'report-cards',
      label: 'Imprimer les bulletins',
      hint: activeClass ? `Aperçu PDF · ${activeClass.name}` : 'PDF & Word',
      to: buildModuleHref('/report-cards', { includeTerm: true }),
      icon: FileText,
      show: hasPermission('report_cards:read'),
      primary: false,
    },
    {
      id: 'student',
      label: 'Inscrire un élève',
      hint: 'Nouveau dossier',
      to: '/students?action=new',
      icon: GraduationCap,
      show: hasPermission('students:write'),
      primary: false,
    },
  ].filter((a) => a.show);

  const setupSteps: SetupStep[] = [
    ...(hasPermission('academic_years:read')
      ? [
          {
            id: 'year',
            label: 'Année scolaire active',
            done: Boolean(activeYear),
            to: '/academic-years',
            detail: activeYear ? activeYear.name : 'Créer et activer une année',
          },
        ]
      : []),
    ...(hasPermission('classes:read')
      ? [
          {
            id: 'classes',
            label: 'Classes créées',
            done: classesCount > 0,
            to: '/classes',
            detail: classesCount > 0 ? `${classesCount} classe(s)` : 'Configurer les niveaux & classes',
          },
        ]
      : []),
    ...(canReadSubjects
      ? [
          {
            id: 'subjects',
            label: 'Matières configurées',
            done: subjectsCount > 0,
            to: buildModuleHref('/subjects'),
            detail: subjectsCount > 0 ? `${subjectsCount} matière(s)` : 'Créer le programme par niveau',
          },
        ]
      : []),
    ...(hasPermission('students:read')
      ? [
          {
            id: 'students',
            label: 'Élèves inscrits',
            done: studentsCount > 0,
            to: '/students?action=new',
            detail: studentsCount > 0 ? `${studentsCount} élève(s)` : 'Inscrire les premiers élèves',
          },
        ]
      : []),
    ...(hasPermission('grades:read')
      ? [
          {
            id: 'assessments',
            label: 'Évaluations créées',
            done: assessmentsCount > 0,
            to: buildModuleHref('/grades', { includeTerm: true, extra: { action: 'new' } }),
            detail:
              assessmentsCount > 0
                ? `${assessmentsCount} évaluation(s)`
                : 'Lancer une session multi-matières',
          },
        ]
      : []),
    ...(hasPermission('report_cards:read')
      ? [
          {
            id: 'bulletins',
            label: 'Bulletins générés',
            done: reportCardsCount > 0,
            to: buildModuleHref('/report-cards', { includeTerm: true }),
            detail:
              reportCardsCount > 0
                ? `${reportCardsCount} bulletin(s)`
                : 'Préparer les bulletins de la période',
          },
        ]
      : []),
  ];

  const completedCount = setupSteps.filter((s) => s.done).length;
  const totalSteps = setupSteps.length;
  const progressPct = totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;
  const showGuide = !onboardingDismissed && totalSteps > 0;

  if (quickActions.length === 0 && !showGuide) return null;

  return (
    <div className="space-y-4">
      {quickActions.length > 0 && (
        <section
          aria-label="Actions rapides"
          className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-[#EAE7DF] dark:border-[#1F2736] bg-[#FAF9F5] dark:bg-[#0D1118]">
            <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              Actions rapides
            </p>
            <button
              type="button"
              onClick={() => setShortcutsModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Raccourcis clavier (?)</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EAE7DF] dark:divide-[#1F2736]">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.id}
                  to={action.to}
                  className="group flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A] transition-colors"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        action.primary
                          ? 'bg-indigo-600 text-white group-hover:bg-indigo-700'
                          : 'bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] text-indigo-600 dark:text-indigo-400 group-hover:border-indigo-300 dark:group-hover:border-indigo-700'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {action.label}
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">
                        {action.hint}
                      </span>
                    </span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-all shrink-0" />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {showGuide && (
        <section
          aria-label="Guide de démarrage"
          className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                {completedCount === totalSteps
                  ? 'Établissement prêt pour la période'
                  : 'Bien démarrer — suivi de configuration'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                  {completedCount}/{totalSteps}
                </span>{' '}
                étapes validées · cliquez sur une étape pour ouvrir directement le module.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="hidden sm:flex items-center gap-2">
                <div className="w-24 h-1.5 rounded-full bg-[#EAE7DF] dark:bg-[#232B3B] overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 dark:bg-indigo-400 rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {progressPct}%
                </span>
              </div>

              <button
                type="button"
                onClick={() => setOnboardingDismissed(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Masquer le guide
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {setupSteps.map((step) => (
              <Link
                key={step.id}
                to={step.to}
                className={`group flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                  step.done
                    ? 'border-[#EAE7DF] dark:border-[#1F2736] bg-[#FAF9F5]/60 dark:bg-[#0D1118]/60 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A]'
                    : 'border-indigo-200/80 dark:border-indigo-900/70 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
                  )}
                  <span className="min-w-0">
                    <span
                      className={`block text-[13px] font-medium truncate ${
                        step.done
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {step.label}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {step.detail}
                    </span>
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
