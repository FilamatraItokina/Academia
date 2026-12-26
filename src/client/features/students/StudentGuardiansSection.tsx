import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit3, Plus, Star, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { StudentGuardianSummary } from '../../types/api.ts';

type GuardianRelationship = StudentGuardianSummary['relationship'];

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  FATHER: 'Père',
  MOTHER: 'Mère',
  LEGAL_GUARDIAN: 'Tuteur légal',
  OTHER: 'Autre responsable',
};

const INPUT_CLS =
  'w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

interface GuardianEditorState {
  guardianId: number | null;
  firstName: string;
  lastName: string;
  phone: string;
  secondaryPhone: string;
  email: string;
  address: string;
  profession: string;
  relationship: GuardianRelationship;
  isPrimaryContact: boolean;
  hasLegalCustody: boolean;
  canPickup: boolean;
}

const EMPTY_EDITOR: GuardianEditorState = {
  guardianId: null,
  firstName: '',
  lastName: '',
  phone: '',
  secondaryPhone: '',
  email: '',
  address: '',
  profession: '',
  relationship: 'MOTHER',
  isPrimaryContact: false,
  hasLegalCustody: true,
  canPickup: true,
};

interface Props {
  studentId: number;
  guardians: StudentGuardianSummary[];
  canEdit: boolean;
}

export function StudentGuardiansSection({ studentId, guardians, canEdit }: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [editor, setEditor] = useState<GuardianEditorState | null>(null);
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<number | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['student-dossier', studentId] });
    void queryClient.invalidateQueries({ queryKey: ['guardians'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (state: GuardianEditorState) => {
      if (state.guardianId === null) {
        return apiFetch('/guardians', {
          method: 'POST',
          body: JSON.stringify({
            firstName: state.firstName.trim(),
            lastName: state.lastName.trim(),
            phone: state.phone.trim(),
            secondaryPhone: state.secondaryPhone.trim(),
            email: state.email.trim(),
            address: state.address.trim(),
            profession: state.profession.trim(),
            initialStudentLink: {
              studentId,
              relationship: state.relationship,
              isPrimaryContact: state.isPrimaryContact,
              hasLegalCustody: state.hasLegalCustody,
              canPickup: state.canPickup,
            },
          }),
        });
      }

      await apiFetch(`/guardians/${state.guardianId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: state.firstName.trim(),
          lastName: state.lastName.trim(),
          phone: state.phone.trim(),
          secondaryPhone: state.secondaryPhone.trim(),
          email: state.email.trim(),
          address: state.address.trim(),
          profession: state.profession.trim(),
        }),
      });
      return apiFetch(`/guardians/${state.guardianId}/students`, {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          relationship: state.relationship,
          isPrimaryContact: state.isPrimaryContact,
          hasLegalCustody: state.hasLegalCustody,
          canPickup: state.canPickup,
        }),
      });
    },
    onSuccess: (_data, state) => {
      invalidate();
      setEditor(null);
      toast.success(
        state.guardianId === null
          ? 'Responsable légal ajouté au dossier.'
          : 'Responsable légal mis à jour.'
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const setPrimaryMutation = useMutation({
    mutationFn: (g: StudentGuardianSummary) =>
      apiFetch(`/guardians/${g.guardianId}/students`, {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          relationship: g.relationship,
          isPrimaryContact: true,
          hasLegalCustody: g.hasLegalCustody,
          canPickup: g.canPickup,
        }),
      }),
    onSuccess: () => {
      invalidate();
      toast.success('Contact principal mis à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Mise à jour impossible.');
    },
  });

  const unlinkMutation = useMutation({
    mutationFn: (guardianId: number) =>
      apiFetch(`/guardians/${guardianId}/students/${studentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      setConfirmUnlinkId(null);
      toast.success('Responsable retiré du dossier élève.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Dissociation impossible.');
    },
  });

  const openAdd = () => {
    setConfirmUnlinkId(null);
    setEditor({
      ...EMPTY_EDITOR,
      isPrimaryContact: guardians.length === 0,
    });
  };

  const openEdit = (g: StudentGuardianSummary) => {
    setConfirmUnlinkId(null);
    setEditor({
      guardianId: g.guardianId,
      firstName: g.firstName,
      lastName: g.lastName,
      phone: g.phone,
      secondaryPhone: g.secondaryPhone ?? '',
      email: g.email ?? '',
      address: g.address ?? '',
      profession: g.profession ?? '',
      relationship: g.relationship,
      isPrimaryContact: g.isPrimaryContact,
      hasLegalCustody: g.hasLegalCustody,
      canPickup: g.canPickup,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    if (!editor.firstName.trim() || !editor.lastName.trim() || editor.phone.trim().length < 5) {
      toast.error('Prénom, nom et téléphone (5 caractères min.) sont requis.');
      return;
    }
    saveMutation.mutate(editor);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Parents &amp; Responsables légaux ({guardians.length})
        </h3>
        <div className="flex items-center gap-3">
          {canEdit && !editor && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 px-2 py-1 rounded hover:bg-indigo-100 dark:hover:bg-indigo-950/80 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter
            </button>
          )}
          <Link
            to="/guardians"
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300"
          >
            Répertoire
          </Link>
        </div>
      </div>

      {editor && (
        <form
          onSubmit={handleSubmit}
          className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-md space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {editor.guardianId === null
                ? 'Nouveau parent / tuteur'
                : 'Modifier le responsable légal'}
            </p>
            <button
              type="button"
              onClick={() => setEditor(null)}
              aria-label="Fermer le formulaire parent"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Prénom *
              </span>
              <input
                type="text"
                required
                value={editor.firstName}
                onChange={(e) => setEditor({ ...editor, firstName: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Nom *
              </span>
              <input
                type="text"
                required
                value={editor.lastName}
                onChange={(e) => setEditor({ ...editor, lastName: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Téléphone principal *
              </span>
              <input
                type="tel"
                required
                value={editor.phone}
                onChange={(e) => setEditor({ ...editor, phone: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Téléphone secondaire
              </span>
              <input
                type="tel"
                value={editor.secondaryPhone}
                onChange={(e) => setEditor({ ...editor, secondaryPhone: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Lien familial
              </span>
              <select
                value={editor.relationship}
                onChange={(e) =>
                  setEditor({ ...editor, relationship: e.target.value as GuardianRelationship })
                }
                className={INPUT_CLS}
              >
                <option value="FATHER">Père</option>
                <option value="MOTHER">Mère</option>
                <option value="LEGAL_GUARDIAN">Tuteur légal</option>
                <option value="OTHER">Autre responsable</option>
              </select>
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                E-mail
              </span>
              <input
                type="email"
                value={editor.email}
                onChange={(e) => setEditor({ ...editor, email: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Profession
              </span>
              <input
                type="text"
                value={editor.profession}
                onChange={(e) => setEditor({ ...editor, profession: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Adresse
              </span>
              <input
                type="text"
                value={editor.address}
                onChange={(e) => setEditor({ ...editor, address: e.target.value })}
                className={INPUT_CLS}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-slate-700 dark:text-slate-300 pt-1">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={editor.isPrimaryContact}
                onChange={(e) => setEditor({ ...editor, isPrimaryContact: e.target.checked })}
              />
              Contact principal
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={editor.hasLegalCustody}
                onChange={(e) => setEditor({ ...editor, hasLegalCustody: e.target.checked })}
              />
              Autorité parentale
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={editor.canPickup}
                onChange={(e) => setEditor({ ...editor, canPickup: e.target.checked })}
              />
              Autorisé à récupérer
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700/80 rounded cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="px-3 py-1 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-60"
            >
              {saveMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      )}

      {guardians.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border border-dashed border-slate-200 dark:border-slate-700/80 rounded text-center">
          Aucun responsable légal associé à cet élève.
        </p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-md">
          {guardians.map((g) => (
            <div key={g.guardianId} className="p-3 text-xs space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {g.firstName} {g.lastName}
                  </span>
                  <span className="ml-2 text-slate-500 dark:text-slate-400">
                    {RELATIONSHIP_LABELS[g.relationship] ?? g.relationship}
                  </span>
                  {g.isPrimaryContact && (
                    <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 px-1.5 py-0.5 rounded">
                      <Star className="w-2.5 h-2.5 fill-current" />
                      Principal
                    </span>
                  )}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1 shrink-0">
                    {!g.isPrimaryContact && (
                      <button
                        type="button"
                        onClick={() => setPrimaryMutation.mutate(g)}
                        disabled={setPrimaryMutation.isPending}
                        title="Définir comme contact principal"
                        aria-label="Définir comme contact principal"
                        className="p-1 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(g)}
                      title="Modifier le responsable"
                      aria-label="Modifier le responsable"
                      className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmUnlinkId(
                          confirmUnlinkId === g.guardianId ? null : g.guardianId
                        )
                      }
                      title="Retirer du dossier élève"
                      aria-label="Retirer du dossier élève"
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {g.phone}
                {g.secondaryPhone ? ` / ${g.secondaryPhone}` : ''}
                {g.email ? ` · ${g.email}` : ''}
              </p>
              {(g.profession || g.address) && (
                <p className="text-slate-500 dark:text-slate-400">
                  {[g.profession, g.address].filter(Boolean).join(' · ')}
                </p>
              )}
              <p className="text-slate-500 dark:text-slate-400">
                {g.hasLegalCustody ? 'Autorité parentale' : 'Sans autorité parentale'} ·{' '}
                {g.canPickup ? 'Autorisé à récupérer l’élève' : 'Sortie non autorisée'}
              </p>
              {confirmUnlinkId === g.guardianId && (
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-rose-700 dark:text-rose-400">
                    Retirer ce responsable du dossier ?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmUnlinkId(null)}
                      className="px-2 py-0.5 text-[11px] border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={unlinkMutation.isPending}
                      onClick={() => unlinkMutation.mutate(g.guardianId)}
                      className="px-2 py-0.5 text-[11px] font-medium text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-60"
                    >
                      Confirmer
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
