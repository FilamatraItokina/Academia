import { Command, Compass, Keyboard, RotateCcw, X } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { SHORTCUT_ROUTES } from '../../context/workspaceContextUtils.ts';

export function KeyboardShortcutsModal() {
  const { hasPermission } = useAuth();
  const {
    shortcutsModalOpen,
    setShortcutsModalOpen,
    onboardingDismissed,
    setOnboardingDismissed,
  } = useWorkspace();

  useEffect(() => {
    if (!shortcutsModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShortcutsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [setShortcutsModalOpen, shortcutsModalOpen]);

  if (!shortcutsModalOpen) return null;

  const allowedRoutes = SHORTCUT_ROUTES.filter(
    (route) => !route.permission || hasPermission(route.permission),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-[2px] animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setShortcutsModalOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Raccourcis clavier et aide"
        className="w-full max-w-lg bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl shadow-2xl overflow-hidden animate-slide-up"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Keyboard className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 leading-tight">
                Raccourcis clavier & aide
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Naviguez plus vite sans quitter le clavier.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            aria-label="Fermer l’aide"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[70dvh] overflow-y-auto overscroll-contain">
          <div>
            <p className="text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500 mb-2.5">
              Actions générales
            </p>
            <div className="divide-y divide-[#F0EEE8] dark:divide-[#1E2533] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="text-slate-700 dark:text-slate-300">
                  Ouvrir la recherche & actions rapides
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-mono bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                    <Command className="w-2.5 h-2.5" />K
                  </kbd>
                  <span className="text-[11px] text-slate-400">ou</span>
                  <kbd className="px-1.5 py-0.5 text-[11px] font-mono bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                    Ctrl+K
                  </kbd>
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="text-slate-700 dark:text-slate-300">Afficher cette aide</span>
                <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                  ?
                </kbd>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="text-slate-700 dark:text-slate-300">
                  Fermer la fenêtre active
                </span>
                <kbd className="px-2 py-0.5 text-[11px] font-mono bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                  Échap
                </kbd>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 mb-2.5">
              <Compass className="w-3.5 h-3.5 text-slate-400" />
              <p className="text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Aller directement à une page
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {allowedRoutes.map((route) => (
                <div
                  key={route.to}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FAF9F5] dark:bg-[#0D1118] border border-[#E5E2D9] dark:border-[#1E2533] text-xs"
                >
                  <span className="text-slate-700 dark:text-slate-300 truncate">{route.label}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                      G
                    </kbd>
                    <span className="text-slate-400 text-[10px]">puis</span>
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-white dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded text-slate-700 dark:text-slate-300">
                      {route.key}
                    </kbd>
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              Astuce : les raccourcis sont automatiquement désactivés lorsque vous saisissez du texte dans un champ.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1118]">
          {onboardingDismissed ? (
            <button
              type="button"
              onClick={() => {
                setOnboardingDismissed(false);
                setShortcutsModalOpen(false);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Réafficher le guide sur l’accueil
            </button>
          ) : (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Votre année, période et classe restent mémorisées.
            </span>
          )}
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
