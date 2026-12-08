import { Building2, LogIn, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton.tsx';
import { ErrorBanner } from '../../components/ui/States.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface AuthModeResponse {
  openTestAccess: boolean;
  localSinglePcMode: boolean;
}

export function LoginPage() {
  const { signInWithGoogle, loading, authError, firebaseUser, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [imageError, setImageError] = useState(false);
  const [authMode, setAuthMode] = useState<AuthModeResponse>({
    openTestAccess: false,
    localSinglePcMode: false,
  });

  useEffect(() => {
    let active = true;
    apiFetch<AuthModeResponse>('/auth/mode')
      .then((mode) => {
        if (active && typeof mode?.openTestAccess === 'boolean') {
          setAuthMode({
            openTestAccess: mode.openTestAccess,
            localSinglePcMode: Boolean(mode.localSinglePcMode),
          });
        }
      })
      .catch(() => {
        // Safe default remains restricted production copy.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-[100dvh] grid lg:grid-cols-2 bg-white dark:bg-slate-950">
      <div className="relative hidden lg:flex flex-col justify-between bg-slate-950 overflow-hidden">
        {!imageError ? (
          <img
            src="/src/assets/images/campus_architecture_courtyard_1795706846248.jpg"
            alt="Cour intérieure d’un établissement secondaire moderne"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950 flex items-center justify-center">
            <Building2 className="w-24 h-24 text-slate-700" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-slate-950/30" />

        <div className="relative z-10 p-10 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-md bg-indigo-600 text-white text-sm font-bold flex items-center justify-center">
            A
          </span>
          <span className="text-xl font-bold tracking-tight text-white">Académia</span>
        </div>

        <div className="relative z-10 p-10 max-w-xl">
          <p className="text-xs font-medium text-indigo-300 tracking-wide">
            Système d’Information Scolaire · Collèges & Lycées
          </p>
          <h1 className="mt-3 text-3xl font-bold text-white leading-tight [text-wrap:balance]">
            Pilotez la scolarité, la pédagogie et l’administration en un seul espace sécurisé.
          </h1>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            Gestion des comptes multi-rôles, dossiers élèves historisés par année scolaire,
            suivi des présences, évaluations et bulletins scolaires.
          </p>
        </div>
      </div>

      <div className="flex flex-col min-h-[100dvh] px-4 py-5 sm:px-10 sm:py-8 lg:px-14 bg-slate-50 dark:bg-slate-950 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between lg:justify-end gap-3 mb-6 sm:mb-8">
          <div className="lg:hidden flex items-center gap-2">
            <span className="w-7 h-7 rounded-md bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">
              A
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Académia
            </span>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-md transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" />
              )}
              <span className="hidden sm:inline">{isDark ? 'Mode clair' : 'Mode sombre'}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-md">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>
                  {authMode.openTestAccess
                    ? 'Accès test ouvert · Démonstration complète'
                    : 'Authentification sécurisée · Accès contrôlé'}
                </span>
              </div>

              <h2 className="mt-3 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
                Connexion à l’espace établissement
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {authMode.openTestAccess
                  ? 'Connectez-vous avec n’importe quel compte Google pour accéder immédiatement à l’application et tester l’ensemble des fonctionnalités.'
                  : 'Connectez-vous avec votre compte Google autorisé par l’établissement pour accéder à votre espace de travail.'}
              </p>

              {authError && (
                <div className="mt-6">
                  <ErrorBanner message={authError} />
                </div>
              )}

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={() => signInWithGoogle()}
                  disabled={loading}
                  className="w-full min-h-[48px] flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  {loading ? 'Vérification en cours...' : 'Continuer avec Google'}
                </button>

                {firebaseUser && authError && (
                  <button
                    type="button"
                    onClick={() => signOut()}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
                  >
                    Changer de compte Google ({firebaseUser.email})
                  </button>
                )}
              </div>

              <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1.5 leading-relaxed">
                <p>
                  {authMode.openTestAccess
                    ? 'Mode test ouvert activé : chaque compte Google connecté est automatiquement activé avec un accès complet pour évaluer l’interface et les modules scolaires.'
                    : 'Accès sur invitation ou validation : tout nouveau compte reste en attente jusqu’à activation et attribution d’un rôle par un administrateur.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
