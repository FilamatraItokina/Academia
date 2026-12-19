import { Building2, KeyRound, Lock, Moon, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { AcademiaLogo } from '../../components/brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton.tsx';
import { ErrorBanner } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { isDesktop } from '../../lib/desktop.ts';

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
  const {
    signInWithGoogle,
    signInWithLocalPassword,
    setupLocalAdmin,
    loading,
    authError,
    authMode,
    firebaseUser,
    signOut,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [imageError, setImageError] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [localValidationError, setLocalValidationError] = useState<string | null>(null);

  const inDesktop = isDesktop();
  const showLocalAuth = authMode.localSinglePcMode || inDesktop;

  const handleLocalLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalValidationError(null);
    if (!email.trim() || !password) {
      setLocalValidationError('Veuillez renseigner votre e-mail et votre mot de passe.');
      return;
    }
    await signInWithLocalPassword(email.trim(), password).catch(() => undefined);
  };

  const handleLocalSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalValidationError(null);
    if (!firstName.trim() || !lastName.trim() || !email.trim()) {
      setLocalValidationError('Tous les champs d’identité sont requis.');
      return;
    }
    if (password.length < 8) {
      setLocalValidationError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalValidationError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    await setupLocalAdmin({
      email: email.trim(),
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      password,
    }).catch(() => undefined);
  };

  const displayedError = localValidationError || authError;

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
            {inDesktop ? 'Édition Bureau · SQLite' : 'Collèges & Lycées'}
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
                Stockage
              </p>
              <p className="mt-1 text-sm font-semibold text-white">
                Base SQLite autonome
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
            {!inDesktop && <PWAInstallButton compact />}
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
          <div className="w-full max-w-[440px]">
            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 sm:p-9 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_45px_-20px_rgba(0,0,0,0.65)]">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-indigo-700 dark:text-indigo-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {showLocalAuth
                    ? authMode.needsLocalSetup
                      ? 'Initialisation du poste · SQLite local'
                      : 'Session locale sécurisée · Hors ligne'
                    : authMode.openTestAccess
                      ? 'Accès test ouvert · Démonstration'
                      : 'Authentification sécurisée · RBAC'}
                </span>
              </div>

              {showLocalAuth && authMode.needsLocalSetup ? (
                <>
                  <h2 className="mt-3.5 font-display text-2xl sm:text-[26px] font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    Créer le compte administrateur
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Premier démarrage détecté. Créez l’administrateur principal qui pilotera
                    l’établissement sur ce poste en toute autonomie.
                  </p>

                  {displayedError && (
                    <div className="mt-5">
                      <ErrorBanner message={displayedError} />
                    </div>
                  )}

                  <form onSubmit={handleLocalSetupSubmit} className="mt-6 space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Prénom
                        </label>
                        <input
                          type="text"
                          required
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          placeholder="Jean"
                          className="w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Nom
                        </label>
                        <input
                          type="text"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          placeholder="Dupont"
                          className="w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Adresse e-mail administrateur
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="direction@etablissement.local"
                        className="w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Mot de passe (8 caractères minimum)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Confirmer le mot de passe
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>
                        {loading ? 'Initialisation en cours...' : 'Créer et ouvrir Académia'}
                      </span>
                    </button>
                  </form>
                </>
              ) : showLocalAuth ? (
                <>
                  <h2 className="mt-3.5 font-display text-2xl sm:text-[26px] font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    Connexion au logiciel local
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Saisissez votre adresse e-mail et votre mot de passe pour accéder aux données
                    SQLite locales de l’établissement.
                  </p>

                  {displayedError && (
                    <div className="mt-5">
                      <ErrorBanner message={displayedError} />
                    </div>
                  )}

                  <form onSubmit={handleLocalLoginSubmit} className="mt-6 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Adresse e-mail
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="direction@etablissement.local"
                        className="w-full px-3 py-2.5 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Mot de passe
                      </label>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                    >
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>{loading ? 'Vérification...' : 'Ouvrir la session'}</span>
                    </button>
                  </form>

                  <div className="mt-6 pt-5 border-t border-[#EAE7DF] dark:border-[#1E2636] text-xs text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-2">
                    <KeyRound className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <p>
                      Toutes les données (élèves, notes, bulletins, comptabilité) sont enregistrées
                      localement dans votre base SQLite sans dépendance internet.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="mt-3.5 font-display text-2xl sm:text-[26px] font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    Accéder à l’espace établissement
                  </h2>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {authMode.openTestAccess
                      ? 'Connectez-vous avec n’importe quel compte Google pour accéder immédiatement à l’application et évaluer l’ensemble des modules.'
                      : 'Connectez-vous avec votre compte Google autorisé par l’établissement pour ouvrir votre session de travail.'}
                  </p>

                  {displayedError && (
                    <div className="mt-6">
                      <ErrorBanner message={displayedError} />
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
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
