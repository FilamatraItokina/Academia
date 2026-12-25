import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Wrench } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type { TechnicalCategoryItem } from '../../types/api.ts';

export function TechnicalCategoriesPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const query = useQuery({
    queryKey: ['technical-categories'],
    queryFn: () => apiFetch<{ items: TechnicalCategoryItem[] }>('/classes/technical-categories'),
  });

  const createCat = useMutation({
    mutationFn: () =>
      apiFetch('/classes/technical-categories', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim(),
        }),
      }),
    onSuccess: () => {
      toast.success('Catégorie technique ajoutée');
      setCode('');
      setName('');
      setDescription('');
      void queryClient.invalidateQueries({ queryKey: ['technical-categories'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteCat = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/classes/technical-categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Catégorie technique supprimée');
      void queryClient.invalidateQueries({ queryKey: ['technical-categories'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    createCat.mutate();
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <Wrench className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Filières du cycle technique (FM, EN, GN…)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Catégories rattachables aux niveaux et classes du cycle technique.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {(query.data?.items ?? []).map((cat) => (
          <div
            key={cat.id}
            className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-[#FAF9F5] dark:bg-slate-800/60"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">{cat.code}</span>
                {cat.name}
              </p>
              {cat.description && (
                <p className="text-[11px] text-slate-500 truncate">{cat.description}</p>
              )}
            </div>
            {canManage && !['FM', 'EN', 'GN'].includes(cat.code) && (
              <button
                type="button"
                onClick={() => deleteCat.mutate(cat.id)}
                aria-label="Supprimer"
                className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {canManage && (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <input
            required
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Code (ex. EL)"
            className="px-2.5 py-2 text-xs font-mono uppercase bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Intitulé de la filière"
            className="px-2.5 py-2 text-xs bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optionnel)"
            className="px-2.5 py-2 text-xs bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <button
            type="submit"
            disabled={createCat.isPending}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter
          </button>
        </form>
      )}
    </div>
  );
}
