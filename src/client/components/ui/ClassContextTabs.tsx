import {
  BookOpen,
  CalendarClock,
  ClipboardList,
  FileText,
  Layers,
  UserCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';

export type ClassModuleKey = 'subjects' | 'timetable' | 'attendance' | 'grades' | 'report-cards';

interface ClassTabDef {
  key: ClassModuleKey;
  to: string;
  label: string;
  permission: string;
  icon: typeof BookOpen;
  includeTerm?: boolean;
  extra?: Record<string, string>;
}

const CLASS_TABS: ClassTabDef[] = [
  {
    key: 'subjects',
    to: '/subjects',
    label: 'Matières',
    permission: 'subjects:read',
    icon: BookOpen,
  },
  {
    key: 'timetable',
    to: '/timetable',
    label: 'Emploi du temps',
    permission: 'timetables:read',
    icon: CalendarClock,
  },
  {
    key: 'attendance',
    to: '/attendance',
    label: 'Appel',
    permission: 'attendance:read',
    icon: UserCheck,
    extra: { tab: 'roll' },
  },
  {
    key: 'grades',
    to: '/grades',
    label: 'Notes',
    permission: 'grades:read',
    icon: ClipboardList,
    includeTerm: true,
  },
  {
    key: 'report-cards',
    to: '/report-cards',
    label: 'Bulletins',
    permission: 'report_cards:read',
    icon: FileText,
    includeTerm: true,
  },
];

export function ClassContextTabs({
  active,
  classIdOverride,
  yearIdOverride,
  termIdOverride,
  classNameLabel,
}: {
  active: ClassModuleKey;
  classIdOverride?: number | null;
  yearIdOverride?: number | null;
  termIdOverride?: number | null;
  classNameLabel?: string | null;
}) {
  const { hasPermission } = useAuth();
  const { activeClass, activeYear, buildModuleHref, classId, yearId, termId } = useWorkspace();

  const resolvedClassId = classIdOverride && classIdOverride > 0 ? classIdOverride : classId;
  const resolvedYearId = yearIdOverride && yearIdOverride > 0 ? yearIdOverride : yearId;
  const resolvedTermId = termIdOverride && termIdOverride > 0 ? termIdOverride : termId;

  const visibleTabs = CLASS_TABS.filter((tab) => hasPermission(tab.permission));
  if (visibleTabs.length <= 1) return null;

  const displayClass =
    classNameLabel?.trim() || (resolvedClassId === activeClass?.id ? activeClass?.name : null);

  return (
    <div className="mb-5 border-b border-[#E5E2D9] dark:border-[#1E2533] flex flex-wrap items-center justify-between gap-2">
      <nav
        aria-label="Modules de la classe"
        className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px min-w-0 max-w-full"
      >
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.key === active;
          const href = buildModuleHref(tab.to, {
            classId: resolvedClassId || null,
            yearId: resolvedYearId || null,
            termId: tab.includeTerm ? resolvedTermId || null : null,
            includeTerm: tab.includeTerm,
            extra: tab.extra,
          });
          return (
            <Link
              key={tab.key}
              to={href}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'border-indigo-600 dark:border-indigo-400 text-indigo-700 dark:text-indigo-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      {displayClass && (
        <Link
          to="/classes"
          className="hidden sm:inline-flex items-center gap-1.5 pb-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          title="Gérer les classes"
        >
          <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-medium text-slate-800 dark:text-slate-200">{displayClass}</span>
          {activeYear && (
            <>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="font-mono tabular-nums text-[11px]">{activeYear.name}</span>
            </>
          )}
        </Link>
      )}
    </div>
  );
}
