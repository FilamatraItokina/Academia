/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { OfflineIndicator } from './client/components/pwa/OfflineIndicator.tsx';
import { AuthProvider, useAuth } from './client/context/AuthContext.tsx';
import { ThemeProvider } from './client/context/ThemeContext.tsx';
import { ToastProvider } from './client/context/ToastContext.tsx';
import { AcademicYearsPage } from './client/features/academic-years/AcademicYearsPage.tsx';
import { AuditLogsPage } from './client/features/audit/AuditLogsPage.tsx';
import { LoginPage } from './client/features/auth/LoginPage.tsx';
import { ClassesPage } from './client/features/classes/ClassesPage.tsx';
import { DashboardPage } from './client/features/dashboard/DashboardPage.tsx';
import { GradesPage } from './client/features/grades/GradesPage.tsx';
import { GuardiansPage } from './client/features/guardians/GuardiansPage.tsx';
import { ProfilePage } from './client/features/profile/ProfilePage.tsx';
import { ReportCardsPage } from './client/features/report-cards/ReportCardsPage.tsx';
import { RolesPage } from './client/features/roles/RolesPage.tsx';
import { SettingsPage } from './client/features/settings/SettingsPage.tsx';
import { StudentsPage } from './client/features/students/StudentsPage.tsx';
import { SubjectsPage } from './client/features/subjects/SubjectsPage.tsx';
import { TeachersPage } from './client/features/teachers/TeachersPage.tsx';
import { UsersPage } from './client/features/users/UsersPage.tsx';

const QUERY_CACHE_KEY = 'academia-rq-cache-v1';
const QUERY_CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount) => (navigator.onLine ? failureCount < 1 : false),
      refetchOnWindowFocus: false,
      networkMode: 'offlineFirst',
      staleTime: 30_000,
      gcTime: 1000 * 60 * 60 * 24,
    },
    mutations: {
      networkMode: 'online',
    },
  },
});

// Hydrate previously fetched read queries for offline consultation
if (typeof window !== 'undefined') {
  try {
    const raw = localStorage.getItem(QUERY_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        savedAt: number;
        entries: Array<{ queryKey: readonly unknown[]; data: unknown; dataUpdatedAt: number }>;
      };
      if (Date.now() - parsed.savedAt < QUERY_CACHE_MAX_AGE_MS && Array.isArray(parsed.entries)) {
        for (const entry of parsed.entries) {
          queryClient.setQueryData(entry.queryKey, entry.data, {
            updatedAt: entry.dataUpdatedAt,
          });
        }
      }
    }
  } catch {
    // Ignore corrupted local cache
  }

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.query.state.status !== 'success') return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      try {
        const queries = queryClient
          .getQueryCache()
          .findAll()
          .filter((q) => {
            if (q.state.status !== 'success') return false;
            const firstKey = String(q.queryKey[0] ?? '');
            return !firstKey.startsWith('palette-');
          })
          .slice(-60)
          .map((q) => ({
            queryKey: q.queryKey,
            data: q.state.data,
            dataUpdatedAt: q.state.dataUpdatedAt,
          }));

        localStorage.setItem(
          QUERY_CACHE_KEY,
          JSON.stringify({ savedAt: Date.now(), entries: queries })
        );
      } catch {
        // Ignore storage quota overflow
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
  return (
    <Routes>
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
        path="/grades"
        element={
          <ProtectedRoute permission="grades:read">
            <GradesPage />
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
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
              <OfflineIndicator />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
