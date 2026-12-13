import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../../hooks/usePWAInstall.ts';
import { isTauri } from '../../lib/tauri.ts';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canInstallNatively, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled || isTauri()) {
    return null;
  }

  const handleClick = async () => {
    if (canInstallNatively) {
      await promptInstall();
    } else {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Installer Académia sur votre appareil"
        title="Installer l’application hors ligne"
        className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact
            ? 'px-2.5 py-1.5 text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)]'
            : 'px-3 py-1.5 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-950/90 border border-indigo-200 dark:border-indigo-800/70'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden xl:inline' : ''}>
          {canInstallNatively ? 'Installer' : 'Hors ligne'}
        </span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuideModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Installer Académia en version hors ligne"
            className="w-full sm:max-w-md bg-[var(--ui-surface)] border-t sm:border border-[var(--ui-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 space-y-4 animate-slide-up"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-[var(--ui-text)]">
                    Installer Académia (mode hors ligne)
                  </h3>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    Accédez à vos données même sans connexion internet
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center p-1 text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-[var(--ui-text)] bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl p-4">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">1.</span>
                  <span>
                    Appuyez sur le bouton <Share className="inline w-3.5 h-3.5 mx-0.5 text-indigo-600 dark:text-indigo-400" />{' '}
                    <strong>Partager</strong> dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">2.</span>
                  <span>
                    Sélectionnez <strong>Sur l’écran d’accueil</strong> puis validez avec{' '}
                    <strong>Ajouter</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 text-xs text-[var(--ui-text)] bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl p-4">
                <p>
                  Le cache hors ligne est actif sur ce navigateur : l’interface et les données
                  consultées restent disponibles sans réseau.
                </p>
                <p className="text-[var(--ui-text-secondary)]">
                  Pour installer le raccourci sur le bureau ou l’écran d’accueil, cliquez sur
                  l’icône d’installation dans la barre d’adresse de Chrome / Edge ou via le menu
                  du navigateur.
                </p>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-[36px] px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
              >
                Compris
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
