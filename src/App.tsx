/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './client/context/AuthContext.tsx';
import { ThemeProvider } from './client/context/ThemeContext.tsx';
import { ToastProvider } from './client/context/ToastContext.tsx';
import { WorkspaceProvider } from './client/context/WorkspaceContext.tsx';
import {
  clearLegacyQueryCache,
  getActiveCacheScopeKey,
  persistUserQueryCache,
} from './client/services/offlineCache.ts';
import { AcademicYearsPage } from './client/features/academic-years/AcademicYearsPage.tsx';
import { AttendancePage } from './client/features/attendance/AttendancePage.tsx';
import { AuditLogsPage } from './client/features/audit/AuditLogsPage.tsx';
import { LoginPage } from './client/features/auth/LoginPage.tsx';
import { CalendarPage } from './client/features/calendar/CalendarPage.tsx';
import { ClassesPage } from './client/features/classes/ClassesPage.tsx';
import { DashboardPage } from './client/features/dashboard/DashboardPage.tsx';
import { ExamsPage } from './client/features/exams/ExamsPage.tsx';
import { GradesPage } from './client/features/grades/GradesPage.tsx';
import { GuardiansPage } from './client/features/guardians/GuardiansPage.tsx';
import { ProfilePage } from './client/features/profile/ProfilePage.tsx';
import { ReportCardsPage } from './client/features/report-cards/ReportCardsPage.tsx';
import { RolesPage } from './client/features/roles/RolesPage.tsx';
import { SettingsPage } from './client/features/settings/SettingsPage.tsx';
import { StatisticsPage } from './client/features/statistics/StatisticsPage.tsx';
import { StudentsPage } from './client/features/students/StudentsPage.tsx';
import { SubjectsPage } from './client/features/subjects/SubjectsPage.tsx';
import { TasksPage } from './client/features/tasks/TasksPage.tsx';
import { TeachersPage } from './client/features/teachers/TeachersPage.tsx';
import { TimetablePage } from './client/features/timetable/TimetablePage.tsx';
import { UsersPage } from './client/features/users/UsersPage.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount) => (navigator.onLine ? failureCount < 1 : false),
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchInterval: 60_000,
      refetchIntervalInBackground: false,
      networkMode: 'offlineFirst',
      staleTime: 30_000,
      gcTime: 1000 * 60 * 60 * 24,
    },
    mutations: {
      networkMode: 'always',
    },
  },
});

if (typeof window !== 'undefined') {
  clearLegacyQueryCache();

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.query.state.status !== 'success') return;
    const activeScope = getActiveCacheScopeKey();
    if (!activeScope) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const currentScope = getActiveCacheScopeKey();
      if (currentScope) {
        persistUserQueryCache(queryClient, currentScope);
      }
    }, 600);
  });
}

function ProtectedRoute({
  children,
  permission,
}: {
  children: ReactNode;
  permission?: string;
}) {
  const { profile, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-300">
        Chargement de votre espace scolaire...
      </div>
    );
  }

  if (!profile) {
    return <LoginPage />;
  }

  if (permission && !hasPermission(permission)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function AppRoutes() {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [phase, setPhase] = useState<'idle' | 'out' | 'in'>('idle');

  useEffect(() => {
    if (location.pathname === displayLocation.pathname) {
      if (location.search !== displayLocation.search || location.hash !== displayLocation.hash) {
        setDisplayLocation(location);
      }
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setDisplayLocation(location);
      setPhase('idle');
      return;
    }

    setPhase('out');
    const exitTimer = window.setTimeout(() => {
      setDisplayLocation(location);
      setPhase('in');
    }, 105);
    return () => window.clearTimeout(exitTimer);
  }, [location, displayLocation.pathname, displayLocation.search, displayLocation.hash]);

  useEffect(() => {
    if (phase !== 'in') return;
    const enterTimer = window.setTimeout(() => {
      setPhase('idle');
    }, 200);
    return () => window.clearTimeout(enterTimer);
  }, [phase, displayLocation.pathname]);

  const wrapperClass =
    phase === 'out'
      ? 'animate-page-out'
      : phase === 'in'
        ? 'animate-page-in'
        : undefined;

  return (
    <div className={wrapperClass}>
    <Routes location={displayLocation}>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/academic-years"
        element={
          <ProtectedRoute permission="academic_years:read">
            <AcademicYearsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/classes"
        element={
          <ProtectedRoute permission="classes:read">
            <ClassesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/students"
        element={
          <ProtectedRoute permission="students:read">
            <StudentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/attendance"
        element={
          <ProtectedRoute permission="attendance:read">
            <AttendancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teachers"
        element={
          <ProtectedRoute permission="teachers:read">
            <TeachersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/guardians"
        element={
          <ProtectedRoute permission="guardians:read">
            <GuardiansPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/subjects"
        element={
          <ProtectedRoute permission="subjects:read">
            <SubjectsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/timetable"
        element={
          <ProtectedRoute permission="timetables:read">
            <TimetablePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/grades"
        element={
          <ProtectedRoute permission="grades:read">
            <GradesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/exams"
        element={
          <ProtectedRoute permission="exams:read">
            <ExamsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/calendar"
        element={
          <ProtectedRoute permission="calendar:read">
            <CalendarPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/tasks"
        element={
          <ProtectedRoute permission="tasks:read">
            <TasksPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/statistics"
        element={
          <ProtectedRoute permission="analytics:read">
            <StatisticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/report-cards"
        element={
          <ProtectedRoute permission="report_cards:read">
            <ReportCardsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/users"
        element={
          <ProtectedRoute permission="users:read">
            <UsersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/roles"
        element={
          <ProtectedRoute permission="roles:read">
            <RolesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/audit"
        element={
          <ProtectedRoute permission="audit:read">
            <AuditLogsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute permission="settings:read">
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter basename={import.meta.env.BASE_URL}>
              <WorkspaceProvider>
                <AppRoutes />
              </WorkspaceProvider>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
