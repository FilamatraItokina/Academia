import { Building2, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { AcademiaLogo } from '../../components/brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton.tsx';
import { ErrorBanner } from '../../components/ui/States.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface AuthModeResponse {
  openTestAccess: boolean;
  localSinglePcMode: boolean;
}

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.4c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.42-.18-2.09H12Z"
      />
      <path
        fill="#4285F4"
        d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.3 13.75A6.01 6.01 0 0 1 6 12c0-.61.11-1.2.3-1.75V7.61H2.89A10 10 0 0 0 2 12c0 1.61.39 3.13 1.07 4.49l3.23-2.74Z"
      />
      <path
        fill="#34A853"
        d="M12 6.05c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.05 3.01 14.74 2 12 2a10 10 0 0 0-9.11 5.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2Z"
      />
    </svg>
  );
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
    <div className="min-h-[100dvh] grid lg:grid-cols-12 bg-[#F7F6F2] dark:bg-[#0B0E14]">
      {/* Left Showcase Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between bg-[#0E131D] overflow-hidden border-r border-white/10">
        {!imageError ? (
          <img
            src="/src/assets/images/campus_architecture_courtyard_1795706846248.jpg"
            alt="Cour intérieure d’un établissement secondaire moderne"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="absolute inset-0 w-full h-full object-cover scale-[1.02] saturate-[0.82] contrast-[1.06]"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0F172A] via-[#0B0E14] to-[#17389A]/40 flex items-center justify-center">
            <Building2 className="w-24 h-24 text-slate-700" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-[#090C11] via-[#0B101A]/70 to-[#090C11]/45" />
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 p-10 xl:p-12 flex items-center justify-between">
          <AcademiaLogo size="lg" subtitle="Système scolaire" tone="dark-surface" />
          <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-slate-300/80">
            Collèges &amp; Lycées
          </span>
        </div>

        <div className="relative z-10 p-10 xl:p-12 space-y-8">
          <div className="max-w-xl">
            <p className="text-xs font-mono uppercase tracking-[0.16em] text-amber-300/90">
              Atelier de pilotage académique
            </p>
            <h1 className="mt-3 font-display text-3xl xl:text-[38px] font-bold text-white leading-[1.12] [text-wrap:balance]">
              L’architecture numérique complète de votre établissement scolaire.
            </h1>
            <p className="mt-4 text-sm xl:text-[15px] text-slate-300 leading-relaxed max-w-lg">
              Centralisez les dossiers élèves historisés, l’appel en temps réel, le suivi
              pédagogique par trimestre et l’édition des bulletins officiels.
            </p>
          </div>

          <div className="grid grid-cols-3 divide-x divide-white/15 border-t border-white/15 pt-5 max-w-2xl">
            <div className="pr-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Gouvernance
              </p>
              <p className="mt-1 text-sm font-semibold text-white">
                8 rôles &amp; RBAC granulaire
              </p>
            </div>
            <div className="px-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Vie scolaire
              </p>
              <p className="mt-1 text-sm font-semibold text-white">
                Appels &amp; flux temps réel
              </p>
            </div>
            <div className="pl-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Édition officielle
              </p>
              <p className="mt-1 text-sm font-semibold text-white">
                Bulletins PDF &amp; Word
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Atelier */}
      <div className="lg:col-span-5 flex flex-col min-h-[100dvh] px-4 py-5 sm:px-10 sm:py-8 xl:px-14 bg-[#F7F6F2] dark:bg-[#0B0E14] bg-atelier-grid pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between lg:justify-end gap-3 mb-6 sm:mb-8">
          <div className="lg:hidden">
            <AcademiaLogo size="sm" subtitle="Gestion scolaire" />
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121721] hover:bg-[#F0EEE8] dark:hover:bg-[#19202E] border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg transition-colors cursor-pointer"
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
          <div className="w-full max-w-[430px]">
            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 sm:p-9 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_45px_-20px_rgba(0,0,0,0.65)]">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-indigo-700 dark:text-indigo-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {authMode.openTestAccess
                    ? 'Accès test ouvert · Démonstration'
                    : 'Authentification sécurisée · RBAC'}
                </span>
              </div>

              <h2 className="mt-3.5 font-display text-2xl sm:text-[26px] font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Accéder à l’espace établissement
              </h2>
              <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {authMode.openTestAccess
                  ? 'Connectez-vous avec n’importe quel compte Google pour accéder immédiatement à l’application et évaluer l’ensemble des modules.'
                  : 'Connectez-vous avec votre compte Google autorisé par l’établissement pour ouvrir votre session de travail.'}
              </p>

              {authError && (
                <div className="mt-6">
                  <ErrorBanner message={authError} />
                </div>
              )}

              <div className="mt-7 space-y-3">
                <button
                  type="button"
                  onClick={() => signInWithGoogle()}
                  disabled={loading}
                  className="w-full min-h-[48px] flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-xl transition-all active:scale-[0.99] whitespace-nowrap cursor-pointer disabled:opacity-60 shadow-sm"
                >
                  <GoogleGlyph />
                  <span>{loading ? 'Vérification en cours...' : 'Continuer avec Google'}</span>
                </button>

                {firebaseUser && authError && (
                  <button
                    type="button"
                    onClick={() => signOut()}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#EDEAE1] dark:hover:bg-[#1E2738] rounded-xl transition-colors cursor-pointer"
                  >
                    Changer de compte Google ({firebaseUser.email})
                  </button>
                )}
              </div>

              <div className="mt-7 pt-5 border-t border-[#EAE7DF] dark:border-[#1E2636] text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                <p>
                  {authMode.openTestAccess
                    ? 'Mode test ouvert activé : chaque compte Google connecté obtient automatiquement un accès complet pour tester l’interface et les modules scolaires.'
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
