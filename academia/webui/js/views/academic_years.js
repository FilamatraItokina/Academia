import { apiFetch } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  emptyState,
  formField,
  icon,
  openModal,
  runWithForceDeleteConfirm,
  showToast,
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

const YEAR_STATUS = {
  ACTIVE: { label: 'Active', variant: 'success' },
  DRAFT: { label: 'Préparation', variant: 'info' },
  CLOSED: { label: 'Clôturée', variant: 'neutral' },
};

export async function renderAcademicYears(container, { actor }) {
  const canManage = hasPerm(actor, 'academic_years:manage');

  async function load() {
    const years = await apiFetch('/api/academic-years');
    render(years);
  }

  function render(years) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Années scolaires & Périodes'),
          el('p', { className: 'page-subtitle' }, 'Cycle de vie complet des années (création, activation, clôture, réouverture, duplication) et découpage en trimestres ou semestres.'),
        ),
        canManage
          ? el(
              'div',
              { className: 'page-actions' },
              el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openYearModal(null, load) }, icon('plus', 15), 'Nouvelle année scolaire'),
            )
          : null,
      ),
    );

    if (!years.length) {
      container.appendChild(
        el(
          'div',
          { className: 'card' },
          emptyState({
            title: 'Aucune année scolaire enregistrée',
            description: 'Créez votre première année scolaire pour organiser les classes, inscriptions et bulletins.',
            actionLabel: canManage ? 'Créer une année scolaire' : null,
            onAction: canManage ? () => openYearModal(null, load) : null,
          }),
        ),
      );
      return;
    }

    for (const y of years) {
      const st = YEAR_STATUS[y.status] || { label: y.status, variant: 'neutral' };
      const actions = [];
      if (canManage) {
        if (y.status === 'DRAFT') {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                await apiFetch(`/api/academic-years/${y.id}/activate`, { method: 'POST', body: {} });
                showToast(`Année ${y.name} activée.`, 'success');
                load();
              },
            }, 'Activer'),
          );
        }
        if (y.status !== 'CLOSED') {
          actions.push(
            el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openYearModal(y, load) }, 'Modifier'),
            el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openTermModal(y, null, load) }, '+ Période'),
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: `Clôturer l’année ${y.name}`,
                  message: 'Les données de cette année passeront en lecture seule jusqu’à une éventuelle réouverture.',
                  confirmLabel: 'Clôturer',
                });
                if (!ok) return;
                await apiFetch(`/api/academic-years/${y.id}/close`, { method: 'POST', body: {} });
                showToast(`Année ${y.name} clôturée.`, 'success');
                load();
              },
            }, 'Clôturer'),
          );
        } else {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-sm',
              onClick: () => openReopenModal(y, load),
            }, 'Réouvrir'),
          );
        }
        actions.push(
          el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openDuplicateModal(y, load) }, icon('copy', 13), 'Dupliquer'),
        );
        if (y.status !== 'ACTIVE') {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-danger-ghost btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: `Supprimer l’année ${y.name}`,
                  message: `Confirmez-vous la suppression de l’année ${y.name} ?`,
                  confirmLabel: 'Supprimer',
                  danger: true,
                });
                if (!ok) return;
                const deleted = await runWithForceDeleteConfirm({
                  forceTitle: `Suppression complète de ${y.name}`,
                  actionFn: (force) => apiFetch(`/api/academic-years/${y.id}?force=${force}`, { method: 'DELETE' }),
                });
                if (deleted) {
                  showToast(`Année ${y.name} supprimée.`, 'success');
                  load();
                }
              },
            }, icon('trash', 13), 'Supprimer'),
          );
        }
      }

      const termsTable = !y.terms.length
        ? el('div', { className: 'card-body muted' }, 'Aucune période configurée pour cette année.')
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, '#'), el('th', {}, 'Période'), el('th', {}, 'Début'), el('th', {}, 'Fin'), el('th', {}, 'État'), canManage && y.status !== 'CLOSED' ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                y.terms.map((t) =>
                  el(
                    'tr',
                    {},
                    el('td', { className: 'mono' }, String(t.order_index)),
                    el('td', { style: 'font-weight:500;' }, t.name),
                    el('td', { className: 'mono' }, t.start_date),
                    el('td', { className: 'mono' }, t.end_date),
                    el('td', {}, t.is_current ? statusBadge('Période active', 'success') : statusBadge('Secondaire', 'neutral')),
                    canManage && y.status !== 'CLOSED'
                      ? el(
                          'td',
                          { className: 'is-right' },
                          el(
                            'div',
                            { className: 'row-actions' },
                            !t.is_current
                              ? el('button', {
                                  type: 'button',
                                  className: 'btn btn-sm',
                                  onClick: async () => {
                                    await apiFetch(`/api/terms/${t.id}/set-current`, { method: 'POST', body: {} });
                                    showToast(`${t.name} définie comme période courante.`, 'success');
                                    load();
                                  },
                                }, 'Activer')
                              : null,
                            el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openTermModal(y, t, load) }, icon('edit', 14)),
                            el('button', {
                              type: 'button',
                              className: 'btn btn-danger-ghost btn-icon btn-sm',
                              title: 'Supprimer',
                              onClick: async () => {
                                const ok = await confirmAction({
                                  title: 'Supprimer la période',
                                  message: `Supprimer « ${t.name} » de l’année ${y.name} ?`,
                                  confirmLabel: 'Supprimer',
                                  danger: true,
                                });
                                if (!ok) return;
                                await apiFetch(`/api/terms/${t.id}`, { method: 'DELETE' });
                                showToast('Période supprimée.', 'success');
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
          );

      container.appendChild(
        el(
          'div',
          { className: 'card' },
          el(
            'div',
            { className: 'card-header' },
            el(
              'div',
              { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;' },
              el('h3', { className: 'card-title' }, y.name),
              statusBadge(st.label, st.variant),
              el('span', { className: 'mono muted', style: 'font-size:12px;' }, `${y.start_date} → ${y.end_date}`),
              el('span', { className: 'muted', style: 'font-size:12px;' }, `• ${y.stats.classes_count} classe(s), ${y.stats.enrollments_count} inscription(s)`),
            ),
            el('div', { className: 'toolbar-group' }, actions),
          ),
          termsTable,
        ),
      );
    }
  }

  await load();
}

function openYearModal(existing, onSaved) {
  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: '2026-2027' });
  const startInp = el('input', { type: 'date', className: 'input', value: existing?.start_date || '2026-09-01' });
  const endInp = el('input', { type: 'date', className: 'input', value: existing?.end_date || '2027-07-03' });
  const modeSel = el('select', { className: 'select' },
    el('option', { value: 'TRIMESTER' }, 'Trimestres (3 périodes auto)'),
    el('option', { value: 'SEMESTER' }, 'Semestres (2 périodes auto)'),
    el('option', { value: 'NONE' }, 'Aucune période automatique'),
  );
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier l’année ${existing.name}` : 'Nouvelle année scolaire',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Libellé (ex: 2026-2027)', nameInp, true),
      formField('Date de rentrée', startInp),
      formField('Date de fin', endInp),
      !existing ? formField('Génération des périodes', modeSel, true) : null,
    ),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'),
      saveBtn,
    ],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      if (existing) {
        await apiFetch(`/api/academic-years/${existing.id}`, {
          method: 'PUT',
          body: { name: nameInp.value, start_date: startInp.value, end_date: endInp.value },
        });
        showToast('Année scolaire modifiée.', 'success');
      } else {
        await apiFetch('/api/academic-years', {
          method: 'POST',
          body: {
            name: nameInp.value,
            start_date: startInp.value,
            end_date: endInp.value,
            auto_generate_periods: modeSel.value,
          },
        });
        showToast('Année scolaire créée.', 'success');
      }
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

function openReopenModal(year, onSaved) {
  const targetSel = el('select', { className: 'select' },
    el('option', { value: 'DRAFT' }, 'Réouvrir en Préparation (DRAFT)'),
    el('option', { value: 'ACTIVE' }, 'Réouvrir et définir comme Année Active'),
  );
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Réouvrir');
  const modal = openModal({
    title: `Réouvrir ${year.name}`,
    body: formField('Statut après réouverture', targetSel, true),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'),
      saveBtn,
    ],
  });
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      await apiFetch(`/api/academic-years/${year.id}/reopen`, { method: 'POST', body: { target_status: targetSel.value } });
      showToast(`Année ${year.name} réouverte.`, 'success');
      modal.close();
      onSaved();
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function openDuplicateModal(year, onSaved) {
  const m = year.name.match(/(\d{4})\s*[-/]\s*(\d{4})/);
  const nextName = m ? `${Number(m[1]) + 1}-${Number(m[2]) + 1}` : `${year.name} (suite)`;
  const shiftDate = (iso) => {
    const parts = iso.split('-');
    return `${Number(parts[0]) + 1}-${parts[1]}-${parts[2]}`;
  };

  const nameInp = el('input', { className: 'input', value: nextName });
  const startInp = el('input', { type: 'date', className: 'input', value: shiftDate(year.start_date) });
  const endInp = el('input', { type: 'date', className: 'input', value: shiftDate(year.end_date) });
  const modeSel = el('select', { className: 'select' },
    el('option', { value: 'COPY_SHIFTED' }, 'Transposer les périodes existantes (+1 an)'),
    el('option', { value: 'TRIMESTER' }, 'Recréer 3 trimestres'),
    el('option', { value: 'SEMESTER' }, 'Recréer 2 semestres'),
  );
  const copyClasses = el('input', { type: 'checkbox', checked: true });
  const copyCurriculum = el('input', { type: 'checkbox', checked: true });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Dupliquer');

  const modal = openModal({
    title: `Dupliquer ${year.name}`,
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom de la nouvelle année', nameInp, true),
      formField('Date de rentrée', startInp),
      formField('Date de fin', endInp),
      formField('Périodes', modeSel, true),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, copyClasses, 'Copier toutes les classes non archivées')),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, copyCurriculum, 'Copier le programme, les coefficients et les enseignants')),
    ),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'),
      saveBtn,
    ],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const res = await apiFetch(`/api/academic-years/${year.id}/duplicate`, {
        method: 'POST',
        body: {
          name: nameInp.value,
          start_date: startInp.value,
          end_date: endInp.value,
          period_mode: modeSel.value,
          copy_classes: copyClasses.checked,
          copy_curriculum: copyCurriculum.checked,
        },
      });
      showToast(`Année dupliquée (${res.copied_classes_count} classe(s), ${res.copied_subjects_count} matière(s)).`, 'success');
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

function openTermModal(year, existing, onSaved) {
  const nextIdx = (year.terms?.length || 0) + 1;
  const nameInp = el('input', { className: 'input', value: existing?.name || `Trimestre ${nextIdx}` });
  const orderInp = el('input', { type: 'number', min: '1', className: 'input', value: String(existing?.order_index || nextIdx) });
  const startInp = el('input', { type: 'date', className: 'input', value: existing?.start_date || year.start_date });
  const endInp = el('input', { type: 'date', className: 'input', value: existing?.end_date || year.end_date });
  const isCurrentChk = el('input', { type: 'checkbox', checked: Boolean(existing?.is_current) });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Ajouter');

  const modal = openModal({
    title: existing ? `Modifier ${existing.name}` : `Nouvelle période (${year.name})`,
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom de la période', nameInp),
      formField('Ordre', orderInp),
      formField('Date de début', startInp),
      formField('Date de fin', endInp),
      !existing ? el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, isCurrentChk, 'Définir comme période active')) : null,
    ),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'),
      saveBtn,
    ],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      if (existing) {
        await apiFetch(`/api/terms/${existing.id}`, {
          method: 'PUT',
          body: {
            name: nameInp.value,
            order_index: Number(orderInp.value),
            start_date: startInp.value,
            end_date: endInp.value,
          },
        });
        showToast('Période mise à jour.', 'success');
      } else {
        await apiFetch(`/api/academic-years/${year.id}/terms`, {
          method: 'POST',
          body: {
            name: nameInp.value,
            order_index: Number(orderInp.value),
            start_date: startInp.value,
            end_date: endInp.value,
            term_type: year.terms?.[0]?.term_type || 'TRIMESTER',
            is_current: isCurrentChk.checked,
          },
        });
        showToast('Période ajoutée.', 'success');
      }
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
