import { apiFetch } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  emptyState,
  formField,
  icon,
  openModal,
  selectOptions,
  showToast,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderGuardians(container, { actor }) {
  const canWrite = hasPerm(actor, 'guardians:write');
  let search = '';
  let studentsCache = [];

  async function load() {
    const [guardians, stRes] = await Promise.all([
      apiFetch(`/api/guardians?search=${encodeURIComponent(search)}`),
      hasPerm(actor, 'students:read') ? apiFetch('/api/students?limit=500&offset=0') : Promise.resolve({ items: [] }),
    ]);
    studentsCache = stRes.items || [];
    render(guardians);
  }

  function render(guardians) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Parents & Responsables légaux'),
          el('p', { className: 'page-subtitle' }, `${guardians.length} responsable(s) enregistré(s) et leurs liens familiaux.`),
        ),
        canWrite
          ? el('div', { className: 'page-actions' }, el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openGuardianModal(null, load) }, icon('plus', 15), 'Nouveau parent'))
          : null,
      ),
    );

    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:240px;', value: search, placeholder: 'Nom, téléphone, e-mail…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { search = searchInp.value; load(); } });

    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('div', { className: 'toolbar-group' }, searchInp, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { search = searchInp.value; load(); } }, 'Rechercher'))),
    );

    if (!guardians.length) {
      card.appendChild(emptyState({
        title: 'Aucun responsable légal trouvé',
        actionLabel: canWrite ? 'Ajouter un parent' : null,
        onAction: canWrite ? () => openGuardianModal(null, load) : null,
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Responsable'), el('th', {}, 'Coordonnées'), el('th', {}, 'Profession'), el('th', {}, 'Élèves associés'), canWrite ? el('th', { className: 'is-right' }, 'Actions') : null)),
            el(
              'tbody',
              {},
              guardians.map((g) =>
                el(
                  'tr',
                  {},
                  el('td', { style: 'font-weight:600;' }, `${g.last_name} ${g.first_name}`),
                  el('td', {}, el('div', {}, g.phone), el('div', { className: 'muted', style: 'font-size:11.5px;' }, g.email || g.secondary_phone || '—')),
                  el('td', { className: 'muted' }, g.profession || '—'),
                  el(
                    'td',
                    {},
                    !g.students.length
                      ? el('span', { className: 'muted' }, 'Aucun élève lié')
                      : el(
                          'div',
                          { style: 'display:flex;flex-wrap:wrap;gap:6px;' },
                          g.students.map((st) =>
                            el(
                              'span',
                              { style: 'display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 6px;border:1px solid var(--border-hairline);border-radius:5px;' },
                              `${st.last_name} ${st.first_name}`,
                              canWrite
                                ? el('button', {
                                    type: 'button',
                                    className: 'btn btn-ghost btn-icon',
                                    style: 'width:16px;height:16px;',
                                    title: 'Dissocier',
                                    onClick: async () => {
                                      await apiFetch(`/api/guardians/${g.id}/links/${st.student_id}`, { method: 'DELETE' });
                                      showToast('Élève dissocié.', 'success');
                                      load();
                                    },
                                  }, icon('close', 11))
                                : null,
                            ),
                          ),
                        ),
                  ),
                  canWrite
                    ? el(
                        'td',
                        { className: 'is-right' },
                        el(
                          'div',
                          { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openLinkModal(g, studentsCache, load) }, '+ Associer élève'),
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openGuardianModal(g, load) }, icon('edit', 14)),
                          el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer',
                            onClick: async () => {
                              const ok = await confirmAction({ title: 'Supprimer le responsable', message: `Supprimer la fiche de ${g.last_name} ${g.first_name} ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              await apiFetch(`/api/guardians/${g.id}`, { method: 'DELETE' });
                              showToast('Responsable supprimé.', 'success');
                              load();
                            },
                          }, icon('trash', 14)),
                        ),
                      )
                    : null,
                ),
              ),
            ),
          ),
        ),
      );
    }
    container.appendChild(card);
  }

  await load();
}

function openGuardianModal(existing, onSaved) {
  const lastName = el('input', { className: 'input', value: existing?.last_name || '' });
  const firstName = el('input', { className: 'input', value: existing?.first_name || '' });
  const phone = el('input', { className: 'input', value: existing?.phone || '' });
  const phone2 = el('input', { className: 'input', value: existing?.secondary_phone || '' });
  const email = el('input', { type: 'email', className: 'input', value: existing?.email || '' });
  const prof = el('input', { className: 'input', value: existing?.profession || '' });
  const address = el('input', { className: 'input', value: existing?.address || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier ${existing.last_name} ${existing.first_name}` : 'Nouveau parent / responsable',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom', lastName),
      formField('Prénom', firstName),
      formField('Téléphone principal', phone),
      formField('Téléphone secondaire', phone2),
      formField('E-mail', email),
      formField('Profession', prof),
      formField('Adresse', address, true),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        last_name: lastName.value,
        first_name: firstName.value,
        phone: phone.value,
        secondary_phone: phone2.value,
        email: email.value,
        profession: prof.value,
        address: address.value,
      };
      if (existing) await apiFetch(`/api/guardians/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/guardians', { method: 'POST', body: payload });
      showToast('Responsable enregistré.', 'success');
      modal.close();
      onSaved();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function openLinkModal(guardian, students, onSaved) {
  const stSel = el('select', { className: 'select' });
  selectOptions(stSel, students, 'id', (s) => `${s.last_name} ${s.first_name} (${s.matricule})`);
  const relSel = el('select', { className: 'select' },
    el('option', { value: 'FATHER' }, 'Père'),
    el('option', { value: 'MOTHER' }, 'Mère'),
    el('option', { value: 'LEGAL_GUARDIAN' }, 'Tuteur légal'),
    el('option', { value: 'OTHER' }, 'Autre proche'),
  );
  const isPrim = el('input', { type: 'checkbox', checked: true });
  const hasCust = el('input', { type: 'checkbox', checked: true });
  const canPick = el('input', { type: 'checkbox', checked: true });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Associer');

  const modal = openModal({
    title: `Associer un élève à ${guardian.last_name} ${guardian.first_name}`,
    body: el(
      'div',
      { className: 'form-grid' },
      formField('Élève', stSel, true),
      formField('Lien de parenté', relSel, true),
      el('div', { className: 'form-field is-full', style: 'gap:8px;' },
        el('label', { className: 'checkbox-row' }, isPrim, 'Contact principal'),
        el('label', { className: 'checkbox-row' }, hasCust, 'Autorité parentale / Garde légale'),
        el('label', { className: 'checkbox-row' }, canPick, 'Autorisé à récupérer l’élève'),
      ),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    if (!stSel.value) return;
    saveBtn.disabled = true;
    try {
      await apiFetch(`/api/guardians/${guardian.id}/links`, {
        method: 'POST',
        body: {
          student_id: Number(stSel.value),
          relationship: relSel.value,
          is_primary_contact: isPrim.checked,
          has_legal_custody: hasCust.checked,
          can_pickup: canPick.checked,
        },
      });
      showToast('Élève associé.', 'success');
      modal.close();
      onSaved();
    } finally {
      saveBtn.disabled = false;
    }
  });
}
