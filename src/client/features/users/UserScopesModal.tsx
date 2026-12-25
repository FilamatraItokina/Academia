import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type { ClassItem, LevelItem, PaginatedResponse, UserProfile } from '../../types/api.ts';

interface ScopeItem {
  scopeType: 'CYCLE' | 'LEVEL' | 'CLASS';
  scopeValue: string;
}

export function UserScopesModal({
  user,
  onClose,
}: {
  user: UserProfile | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ScopeItem[]>([]);

  const scopesQuery = useQuery({
    queryKey: ['user-scopes', user?.id],
    queryFn: () => apiFetch<{ scopes: ScopeItem[] }>(`/users/${user!.id}/scopes`),
    enabled: Boolean(user),
  });

  const levelsQuery = useQuery({
    queryKey: ['levels'],
    queryFn: () => apiFetch<{ items: LevelItem[] }>('/classes/levels'),
    enabled: Boolean(user),
  });

  const classesQuery = useQuery({
    queryKey: ['classes-for-scopes'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?limit=200'),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (scopesQuery.data) {
      setSelected(
        scopesQuery.data.scopes.map((s) => ({
          scopeType: s.scopeType,
          scopeValue: String(s.scopeValue),
        })),
      );
    }
  }, [scopesQuery.data]);

  const toggle = (scopeType: ScopeItem['scopeType'], scopeValue: string) => {
    setSelected((prev) => {
      const exists = prev.some((s) => s.scopeType === scopeType && s.scopeValue === scopeValue);
      if (exists) return prev.filter((s) => !(s.scopeType === scopeType && s.scopeValue === scopeValue));
      return [...prev, { scopeType, scopeValue }];
    });
  };

  const hasScope = (scopeType: ScopeItem['scopeType'], scopeValue: string) =>
    selected.some((s) => s.scopeType === scopeType && s.scopeValue === scopeValue);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/users/${user!.id}/scopes`, {
        method: 'PUT',
        body: JSON.stringify({ scopes: selected }),
      }),
    onSuccess: () => {
      toast.success('Périmètres d’accès mis à jour');
      void queryClient.invalidateQueries({ queryKey: ['user-scopes', user?.id] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!user) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg max-h-[85vh] overflow-hidden bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl flex flex-col animate-modal-in">
        <div className="px-5 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-display text-base font-bold">
              Périmètres d’accès — {user.firstName} {user.lastName}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4 text-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sans restriction sélectionnée, l’utilisateur conserve l’accès complet selon son rôle. Sélectionnez des cycles, niveaux ou classes pour limiter strictement son périmètre (appliqué côté serveur).
          </p>

          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2">Cycles</p>
            <div className="flex flex-wrap gap-2">
              {(['COLLEGE', 'LYCEE', 'TECHNIQUE'] as const).map((cycle) => (
                <label
                  key={cycle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-[#E5E2D9] dark:border-[#252E3F] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={hasScope('CYCLE', cycle)}
                    onChange={() => toggle('CYCLE', cycle)}
                  />
                  <span>{cycle === 'COLLEGE' ? 'Collège' : cycle === 'LYCEE' ? 'Lycée' : 'Technique'}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2">Niveaux</p>
            <div className="flex flex-wrap gap-2">
              {(levelsQuery.data?.items ?? []).map((lvl) => (
                <label
                  key={lvl.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border border-[#E5E2D9] dark:border-[#252E3F] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={hasScope('LEVEL', String(lvl.id))}
                    onChange={() => toggle('LEVEL', String(lvl.id))}
                  />
                  <span>{lvl.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2">Classes</p>
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
              {(classesQuery.data?.items ?? []).map((cls) => (
                <label
                  key={cls.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border border-[#E5E2D9] dark:border-[#252E3F] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={hasScope('CLASS', String(cls.id))}
                    onChange={() => toggle('CLASS', String(cls.id))}
                  />
                  <span>{cls.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="px-5 py-3.5 border-t border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Réinitialiser (accès complet)
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer">
              Annuler
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
            >
              Enregistrer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
