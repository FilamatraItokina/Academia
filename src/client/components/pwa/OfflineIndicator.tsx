import { CheckCircle2, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.ts';
import { subscribeSyncState } from '../../services/syncQueue.ts';

export function OfflineIndicator() {
  const { isOnline } = useOnlineStatus();
  const [justReconnected, setJustReconnected] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const wasOfflineRef = useRef(false);

  useEffect(() => subscribeSyncState((s) => setPendingCount(s.pendingCount)), []);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setJustReconnected(false);
      return;
    }

    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setJustReconnected(true);
      const timer = setTimeout(() => setJustReconnected(false), 3500);
      return () => clearTimeout(timer);
    }
  }, [isOnline]);

  if (isOnline && !justReconnected) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 left-4 right-4 lg:left-auto lg:bottom-4 lg:right-4 z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-lg text-xs font-medium transition-all animate-slide-up ${
        isOnline
          ? 'bg-emerald-950 text-emerald-100 border-emerald-700'
          : 'bg-amber-950 text-amber-100 border-amber-700'
      }`}
    >
      {isOnline ? (
        <>
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            {pendingCount > 0
              ? `Connexion rétablie — Synchronisation de ${pendingCount} modification(s)...`
              : 'Connexion rétablie — Synchronisation active'}
          </span>
        </>
      ) : (
        <>
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Mode hors ligne — Lecture et saisies sauvegardées localement
            {pendingCount > 0 ? ` (${pendingCount} en attente)` : ''}
          </span>
        </>
      )}
    </div>
  );
}
