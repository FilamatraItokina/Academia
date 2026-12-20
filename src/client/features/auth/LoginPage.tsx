import {
  Building2,
  ImagePlus,
  KeyRound,
  Lock,
  Moon,
  PlusCircle,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import { AcademiaLogo } from '../../components/brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton.tsx';
import { ErrorBanner } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { getDesktopConfig, isDesktop } from '../../lib/desktop.ts';
import { fileToResizedIconDataUrl } from '../../utils/imageUpload.ts';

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

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500';

export function LoginPage() {
  const {
    registeredSchools,
    registerSchool,
    signInWithSchool,
    signInSchoolUser,
    signInWithGoogle,
    loading,
    authError,
    authMode,
    firebaseUser,
    signOut,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [imageError, setImageError] = useState(false);

  const hasRegisteredSchool = registeredSchools.length > 0;
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [validationError, setValidationError] = useState<string | null>(null);

  // Registered school staff login fields
  const [selectedSchoolId, setSelectedSchoolId] = useState<number>(0);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  // Fallback school login fields (when 0 schools locally)
  const [loginSchoolName, setLoginSchoolName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // School registration fields
  const [schoolName, setSchoolName] = useState('');
  const [customAppName, setCustomAppName] = useState('');
  const [customAppIconUrl, setCustomAppIconUrl] = useState('');
  const [schoolType, setSchoolType] = useState<'COLLEGE' | 'LYCEE' | 'LYCEE_COLLEGE'>(
    'LYCEE_COLLEGE'
  );
  const [academicSystem, setAcademicSystem] = useState<'TRIMESTER' | 'SEMESTER' | 'BIMESTER'>('TRIMESTER');
  const [gradingScale, setGradingScale] = useState(20);
  const [currency, setCurrency] = useState('EUR');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [schoolPhone, setSchoolPhone] = useState('');
  const [schoolAddress, setSchoolAddress] = useState('');
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Read-only Electron server mode display
  const inDesktop = isDesktop();
  const [desktopStatusLabel, setDesktopStatusLabel] = useState<string>('Mode local hors ligne');

  useEffect(() => {
    if (!inDesktop) return;
    void getDesktopConfig().then((cfg) => {
      if (!cfg) return;
      if (cfg.mode === 'lan' && cfg.remoteUrl) {
        setDesktopStatusLabel(`Serveur de l’école (LAN) · ${cfg.remoteUrl}`);
      } else if (cfg.shareOnLan) {
        setDesktopStatusLabel(`Serveur local partagé (LAN) · Port ${cfg.activePort}`);
      } else {
        setDesktopStatusLabel(`Mode local hors ligne · Port ${cfg.activePort}`);
      }
    });
  }, [inDesktop]);

  useEffect(() => {
    if (registeredSchools.length === 0) return;
    if (!registeredSchools.some((s) => s.id === selectedSchoolId)) {
      setSelectedSchoolId(registeredSchools[0].id);
    }
  }, [registeredSchools, selectedSchoolId]);

  const activeSchool =
    registeredSchools.find((s) => s.id === selectedSchoolId) ?? registeredSchools[0] ?? null;

  const handleStaffLogin = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!staffEmail.trim() || !staffPassword) {
      setValidationError('Saisissez votre adresse e-mail et votre mot de passe.');
      return;
    }
    await signInSchoolUser(staffEmail.trim(), staffPassword, activeSchool?.id).catch(
      () => undefined
    );
  };

  const handleSchoolLogin = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!loginSchoolName.trim() || !loginPassword) {
      setValidationError('Saisissez le nom exact de l’école et votre mot de passe.');
      return;
    }
    await signInWithSchool(loginSchoolName.trim(), loginPassword).catch(() => undefined);
  };

  const handleSchoolRegister = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!schoolName.trim()) {
      setValidationError('Le nom de l’établissement est obligatoire.');
      return;
    }
    if (!adminFirstName.trim() || !adminLastName.trim() || !adminEmail.trim()) {
      setValidationError('Veuillez renseigner les informations du responsable principal.');
      return;
    }
    if (regPassword.length < 8) {
      setValidationError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setValidationError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    await registerSchool({
      name: schoolName.trim(),
      appName: customAppName.trim() || schoolName.trim(),
      appIconUrl: customAppIconUrl,
      schoolType,
      academicSystem,
      gradingScale: Number(gradingScale) || 20,
      currency: currency.trim().toUpperCase() || 'EUR',
      email: schoolEmail.trim(),
      phone: schoolPhone.trim(),
      address: schoolAddress.trim(),
      adminFirstName: adminFirstName.trim(),
      adminLastName: adminLastName.trim(),
      adminEmail: adminEmail.trim(),
      password: regPassword,
    }).catch(() => undefined);
  };

  const handleRegisterIconChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setValidationError(null);
    try {
      const dataUrl = await fileToResizedIconDataUrl(file);
      setCustomAppIconUrl(dataUrl);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Impossible de charger cette icône.');
    }
  };

  const displayedError = validationError || authError;

  return (
    <div className="min-h-[100dvh] grid lg:grid-cols-12 bg-[#F7F6F2] dark:bg-[#0B0E14]">
      {/* Left Showcase Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between bg-[#0E131D] overflow-hidden border-r border-white/10">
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
            {inDesktop ? 'Édition Bureau · 100 % hors ligne' : 'Mode local · Hors ligne'}
          </span>
        </div>

        <div className="relative z-10 p-10 xl:p-12 space-y-8">
          <div className="max-w-xl">
            <p className="text-xs font-mono uppercase tracking-[0.16em] text-amber-300/90">
              Gestion scolaire locale
            </p>
            <h1 className="mt-3 font-display text-3xl xl:text-[38px] font-bold text-white leading-[1.12] [text-wrap:balance]">
              Votre établissement, vos bulletins et vos données stockés localement sur ce poste.
            </h1>
            <p className="mt-4 text-sm xl:text-[15px] text-slate-300 leading-relaxed max-w-lg">
              Une fois l’école enregistrée sur cet ordinateur, chaque membre du personnel se
              connecte directement avec son adresse e-mail et son mot de passe.
            </p>
          </div>

          <div className="grid grid-cols-3 divide-x divide-white/15 border-t border-white/15 pt-5 max-w-2xl">
            <div className="pr-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Isolation
              </p>
              <p className="mt-1 text-sm font-semibold text-white">1 base dédiée / école</p>
            </div>
            <div className="px-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Fonctionnement
              </p>
              <p className="mt-1 text-sm font-semibold text-white">100 % hors ligne</p>
            </div>
            <div className="pl-5">
              <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-slate-400">
                Édition officielle
              </p>
              <p className="mt-1 text-sm font-semibold text-white">Bulletins PDF &amp; Word</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Onboarding Panel */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col min-h-[100dvh] px-4 py-5 sm:px-8 sm:py-6 xl:px-10 bg-[#F7F6F2] dark:bg-[#0B0E14] bg-atelier-grid overflow-y-auto">
        <div className="flex items-center justify-between lg:justify-end gap-3 mb-5">
          <div className="lg:hidden">
            <AcademiaLogo size="sm" subtitle="Gestion scolaire" />
          </div>

          <div className="flex items-center gap-2">
            {!inDesktop && <PWAInstallButton compact />}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121721] hover:bg-[#F0EEE8] dark:hover:bg-[#19202E] border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" />
              )}
              <span className="hidden sm:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center py-2">
          <div className="w-full max-w-[480px] space-y-4">
            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-5 sm:p-7 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_45px_-20px_rgba(0,0,0,0.65)]">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-indigo-700 dark:text-indigo-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {hasRegisteredSchool ? 'Connexion du personnel' : 'Installation de l’établissement'}
                </span>
              </div>

              {!hasRegisteredSchool && (
                <div className="mt-4 grid grid-cols-2 gap-1 p-1 bg-[#F0EEE8] dark:bg-[#181F2C] rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setValidationError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      tab === 'register' || !hasRegisteredSchool
                        ? 'bg-white dark:bg-[#121721] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Inscrire une école</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setValidationError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      tab === 'login'
                        ? 'bg-white dark:bg-[#121721] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Ouvrir une école</span>
                  </button>
                </div>
              )}

              {displayedError && (
                <div className="mt-4">
                  <ErrorBanner message={displayedError} />
                </div>
              )}

              {hasRegisteredSchool && tab === 'login' && activeSchool ? (
                <form onSubmit={handleStaffLogin} className="mt-5 space-y-4">
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-[#FAF9F5] dark:bg-[#181F2C]/80 border border-[#E5E2D9] dark:border-[#252E3F]">
                    <AcademiaLogo
                      size="md"
                      showWordmark={false}
                      appName={activeSchool.appName || activeSchool.name}
                      appIconUrl={activeSchool.appIconUrl || undefined}
                    />
                    <div className="min-w-0">
                      <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {activeSchool.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Établissement enregistré sur ce poste
                      </p>
                    </div>
                  </div>

                  {registeredSchools.length > 1 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Établissement
                      </label>
                      <select
                        value={activeSchool.id}
                        onChange={(e) => setSelectedSchoolId(Number(e.target.value))}
                        className={INPUT_CLASS}
                      >
                        {registeredSchools.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
                      Se connecter à votre compte
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                      Entrez votre adresse e-mail et votre mot de passe pour ouvrir votre espace.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Adresse e-mail
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="username"
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="nom@ecole.org"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mot de passe
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      placeholder="••••••••"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{loading ? 'Connexion en cours...' : 'Se connecter'}</span>
                  </button>

                  <div className="pt-2 border-t border-[#EAE7DF] dark:border-[#1E2636] text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('register');
                        setValidationError(null);
                      }}
                      className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                    >
                      Inscrire un autre établissement sur ce poste
                    </button>
                  </div>
                </form>
              ) : tab === 'login' ? (
                <form onSubmit={handleSchoolLogin} className="mt-5 space-y-4">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
                      Ouvrir un établissement existant
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                      Saisissez le nom exact de votre école et son mot de passe d’accès.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nom exact de l’école
                    </label>
                    <input
                      type="text"
                      required
                      value={loginSchoolName}
                      onChange={(e) => setLoginSchoolName(e.target.value)}
                      placeholder="Ex. Lycée Moderne d’Excellence"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mot de passe
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{loading ? 'Connexion en cours...' : 'Accéder à mon école'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSchoolRegister} className="mt-5 space-y-3.5">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
                      Inscrire un nouvel établissement
                    </h2>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      Créez l’espace dédié de votre école. Il sera accessible partout avec son nom
                      exact et ce mot de passe.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nom officiel de l’école *
                    </label>
                    <input
                      type="text"
                      required
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      placeholder="Ex. Collège Saint-Michel"
                      className={INPUT_CLASS}
                    />
                  </div>

                  {/* Custom App Name & Icon */}
                  <div className="p-3 rounded-xl bg-[#FAF9F5] dark:bg-[#181F2C]/80 border border-[#E5E2D9] dark:border-[#252E3F] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                        Identité de l’application (optionnel)
                      </span>
                      <AcademiaLogo
                        size="sm"
                        showWordmark={false}
                        appName={customAppName.trim() || schoolName.trim() || 'Académia'}
                        appIconUrl={customAppIconUrl}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Nom de l’app
                        </label>
                        <input
                          type="text"
                          maxLength={60}
                          value={customAppName}
                          onChange={(e) => setCustomAppName(e.target.value)}
                          placeholder={schoolName.trim() || 'Ex. Saint-Michel ERP'}
                          className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#121721] text-slate-900 dark:text-slate-100 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-white dark:bg-[#121721] border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg cursor-pointer whitespace-nowrap">
                          <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                          <span>{customAppIconUrl ? 'Changer l’icône' : 'Choisir une icône'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={(e) => void handleRegisterIconChange(e)}
                            className="sr-only"
                          />
                        </label>
                        {customAppIconUrl && (
                          <button
                            type="button"
                            onClick={() => setCustomAppIconUrl('')}
                            aria-label="Supprimer l’icône personnalisée"
                            className="p-1.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Type d’établissement
                      </label>
                      <select
                        value={schoolType}
                        onChange={(e) =>
                          setSchoolType(e.target.value as 'COLLEGE' | 'LYCEE' | 'LYCEE_COLLEGE')
                        }
                        className={INPUT_CLASS}
                      >
                        <option value="LYCEE_COLLEGE">Collège &amp; Lycée</option>
                        <option value="COLLEGE">Collège</option>
                        <option value="LYCEE">Lycée</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Système académique
                      </label>
                      <select
                        value={academicSystem}
                        onChange={(e) =>
                          setAcademicSystem(e.target.value as 'TRIMESTER' | 'SEMESTER' | 'BIMESTER')
                        }
                        className={INPUT_CLASS}
                      >
                        <option value="TRIMESTER">Trimestres (3)</option>
                        <option value="SEMESTER">Semestres (2)</option>
                        <option value="BIMESTER">Bimestres (2 mois)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Barème
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={100}
                        value={gradingScale}
                        onChange={(e) => setGradingScale(Number(e.target.value))}
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Devise
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                        placeholder="EUR"
                        className={`${INPUT_CLASS} font-mono uppercase`}
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Téléphone
                      </label>
                      <input
                        type="text"
                        value={schoolPhone}
                        onChange={(e) => setSchoolPhone(e.target.value)}
                        placeholder="+221..."
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        E-mail de l’école
                      </label>
                      <input
                        type="email"
                        value={schoolEmail}
                        onChange={(e) => setSchoolEmail(e.target.value)}
                        placeholder="contact@ecole.org"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Adresse / Ville
                      </label>
                      <input
                        type="text"
                        value={schoolAddress}
                        onChange={(e) => setSchoolAddress(e.target.value)}
                        placeholder="Quartier, ville"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#EAE7DF] dark:border-[#1E2636] space-y-3">
                    <p className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                      Responsable principal &amp; sécurité
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Prénom *
                        </label>
                        <input
                          type="text"
                          required
                          value={adminFirstName}
                          onChange={(e) => setAdminFirstName(e.target.value)}
                          placeholder="Amadou"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Nom *
                        </label>
                        <input
                          type="text"
                          required
                          value={adminLastName}
                          onChange={(e) => setAdminLastName(e.target.value)}
                          placeholder="Diallo"
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        E-mail du responsable *
                      </label>
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="direction@ecole.org"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Mot de passe (min. 8) *
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Confirmer *
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    <span>
                      {loading ? 'Création de l’école...' : 'Inscrire et ouvrir l’espace'}
                    </span>
                  </button>

                  {hasRegisteredSchool && (
                    <div className="pt-2 border-t border-[#EAE7DF] dark:border-[#1E2636] text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('login');
                          setValidationError(null);
                        }}
                        className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                      >
                        Retour à la connexion du personnel
                      </button>
                    </div>
                  )}
                </form>
              )}

              {!inDesktop && authMode.openTestAccess && (
                <div className="mt-5 pt-4 border-t border-[#EAE7DF] dark:border-[#1E2636] space-y-2.5">
                  <button
                    type="button"
                    onClick={() => signInWithGoogle()}
                    disabled={loading}
                    className="w-full min-h-[40px] flex items-center justify-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-[#F7F6F2] dark:bg-[#181F2C] hover:bg-[#EDEAE1] dark:hover:bg-[#1E2738] border border-[#E5E2D9] dark:border-[#252E3F] rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <GoogleGlyph />
                    <span>Continuer avec un compte Google</span>
                  </button>
                  {firebaseUser && authError && (
                    <button
                      type="button"
                      onClick={() => signOut()}
                      className="w-full py-1.5 text-[11px] text-slate-500 hover:underline cursor-pointer"
                    >
                      Changer de compte Google ({firebaseUser.email})
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Read-only Electron server mode indicator */}
            {inDesktop && (
              <div className="bg-white/80 dark:bg-[#121721]/80 border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate text-slate-600 dark:text-slate-400 font-mono">
                    {desktopStatusLabel}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
