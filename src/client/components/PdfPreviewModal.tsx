import { Download, Printer, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { initBackendBaseUrl, isDesktop, openDesktopPdfPreview, saveBinaryFile } from '../lib/desktop.ts';
import { apiUrl, getAccessToken } from '../services/apiClient.ts';

interface PdfPreviewModalProps {
  open: boolean;
  title: string;
  endpointPath: string | null;
  filename: string;
  onClose: () => void;
}

export function PdfPreviewModal({
  open,
  title,
  endpointPath,
  filename,
  onClose,
}: PdfPreviewModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [blob, setBlob] = useState<Blob | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !endpointPath) {
      setBlob(null);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setError(null);
      setLoading(false);
      setFrameLoaded(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const loadPdf = async () => {
      setLoading(true);
      setFrameLoaded(false);
      setError(null);
      setBlob(null);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });

      try {
        const desktop = isDesktop();
        if (desktop) {
          await initBackendBaseUrl();
        }
        const token = await getAccessToken();
        if (!token) throw new Error('Session expirée.');
        const res = await fetch(apiUrl(endpointPath), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          throw new Error('Impossible de charger l’aperçu PDF du document.');
        }
        const responseBlob = await res.blob();
        const pdfBlob =
          responseBlob.type.toLowerCase().startsWith('application/pdf')
            ? responseBlob
            : new Blob([responseBlob], { type: 'application/pdf' });
        const signature = await pdfBlob.slice(0, 5).text();
        if (signature !== '%PDF-') {
          throw new Error('Le serveur n’a pas renvoyé un document PDF valide. Vérifiez la génération du document.');
        }
        if (cancelled) return;
        if (desktop) {
          const opened = await openDesktopPdfPreview(pdfBlob, filename);
          if (!opened) throw new Error('Impossible d’ouvrir la fenêtre de prévisualisation PDF.');
          if (!cancelled) onCloseRef.current();
          return;
        }
        createdUrl = URL.createObjectURL(pdfBlob);
        setBlob(pdfBlob);
        setBlobUrl(createdUrl);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Erreur lors du chargement de l’aperçu PDF.'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, endpointPath]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handlePrint = () => {
    const frame = iframeRef.current;
    const win = frame?.contentWindow;
    if (!blobUrl || !frameLoaded || !win) {
      setError('Le document n’est pas encore prêt pour l’impression. Attendez la fin du chargement de l’aperçu.');
      return;
    }
    try {
      win.focus();
      // Let Chromium finish painting the PDF viewer before opening the print dialog.
      window.setTimeout(() => {
        try {
          win.print();
        } catch {
          window.open(blobUrl, '_blank', 'noopener,noreferrer');
        }
      }, 100);
    } catch {
      if (blobUrl) {
        const printFrame = document.createElement('iframe');
        printFrame.style.position = 'fixed';
        printFrame.style.width = '0';
        printFrame.style.height = '0';
        printFrame.style.border = '0';
        printFrame.src = blobUrl;
        document.body.appendChild(printFrame);
        printFrame.onload = () => {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
          setTimeout(() => document.body.removeChild(printFrame), 60_000);
        };
      }
    }
  };

  const handleDownload = async () => {
    if (!blob) return;
    await saveBinaryFile(blob, filename);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-[2px] p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full h-full max-w-6xl max-h-[94dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-slate-900">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {filename}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!blobUrl || loading || !frameLoaded}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer
            </button>
            <button
              type="button"
              disabled={!blob || loading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Télécharger PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’aperçu"
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Fermer</span>
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-200/80 dark:bg-slate-950 relative overflow-hidden">
          {(loading || (blobUrl && !frameLoaded)) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <div className="w-7 h-7 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
              <span>{loading ? 'Préparation du PDF…' : 'Ouverture du visualiseur PDF…'}</span>
            </div>
          )}

          {error && !loading && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-md rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/70 p-4 text-center space-y-2">
                <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                  Aperçu indisponible
                </p>
                <p className="text-xs text-red-800 dark:text-red-300">{error}</p>
              </div>
            </div>
          )}

          {blobUrl && !loading && !error && (
            <iframe
              key={blobUrl}
              ref={iframeRef}
              src={`${blobUrl}#toolbar=1&navpanes=0&view=FitH`}
              title={title}
              onLoad={() => setFrameLoaded(true)}
              className="w-full h-full border-0 bg-white"
              style={{ colorScheme: 'light' }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
