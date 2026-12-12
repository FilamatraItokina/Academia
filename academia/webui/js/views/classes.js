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
  selectOptions,
  showToast,
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderClasses(container, { actor }) {
  const canManage = hasPerm(actor, 'classes:manage');
  let activeTab = 'classes';
  let yearFilter = '';
  let search = '';
  let includeArchived = false;

  let years = [];
  let levels = [];
  let series = [];
  let classrooms = [];
  let classes = [];

  async function loadAll() {
    [years, levels, series, classrooms] = await Promise.all([
      apiFetch('/api/academic-years'),
      apiFetch('/api/levels'),
      apiFetch('/api/series'),
      apiFetch('/api/classrooms'),
    ]);
    if (!yearFilter) {
      const act = years.find((y) => y.status === 'ACTIVE') || years[0];
      if (act) yearFilter = String(act.id);
    }
    const qs = new URLSearchParams({ include_archived: String(includeArchived) });
    if (yearFilter) qs.set('academic_year_id', yearFilter);
    if (search.trim()) qs.set('search', search.trim());
    classes = await apiFetch(`/api/classes?${qs.toString()}`);
    render();
  }

  function render() {
    clearNode(container);

    const tabs = el(
      'div',
      { className: 'tabs' },
      [
        ['classes', `Classes (${classes.length})`],
        ['levels', `Niveaux (${levels.length})`],
        ['series', `Séries (${series.length})`],
        ['classrooms', `Salles (${classrooms.length})`],
      ].map(([id, label]) =>
        el(
          'button',
          {
            type: 'button',
            className: `tab-btn ${activeTab === id ? 'is-active' : ''}`,
            onClick: () => {
              activeTab = id;
              render();
            },
          },
          label,
        ),
      ),
    );

    const primaryAction = () => {
      if (!canManage) return null;
      if (activeTab === 'classes') return el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openClassModal(null, { years, levels, series, classrooms }, loadAll) }, icon('plus', 15), 'Nouvelle classe');
      if (activeTab === 'levels') return el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openLevelModal(null, loadAll) }, icon('plus', 15), 'Nouveau niveau');
      if (activeTab === 'series') return el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openSeriesModal(null, loadAll) }, icon('plus', 15), 'Nouvelle série');
      return el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openClassroomModal(null, loadAll) }, icon('plus', 15), 'Nouvelle salle');
    };

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Classes, Niveaux, Séries & Salles'),
          el('p', { className: 'page-subtitle' }, 'Structure pédagogique et capacités d’accueil de l’établissement.'),
        ),
        el('div', { className: 'page-actions' }, tabs, primaryAction()),
      ),
    );

    if (activeTab === 'classes') renderClassesTab();
    else if (activeTab === 'levels') renderLevelsTab();
    else if (activeTab === 'series') renderSeriesTab();
    else renderClassroomsTab();
  }

  function renderClassesTab() {
    const yearSel = el('select', { className: 'select input-sm' });
    selectOptions(yearSel, years, 'id', (y) => `${y.name} (${y.status === 'ACTIVE' ? 'Active' : y.status === 'CLOSED' ? 'Clôturée' : 'Brouillon'})`, 'Toutes les années');
    yearSel.value = yearFilter;
    yearSel.addEventListener('change', () => { yearFilter = yearSel.value; loadAll(); });

    const searchInp = el('input', { className: 'input input-sm', value: search, placeholder: 'Filtrer par nom ou niveau…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { search = searchInp.value; loadAll(); } });

    const archChk = el('label', { className: 'checkbox-row', style: 'font-size:12px;' },
      el('input', { type: 'checkbox', checked: includeArchived, onChange: (e) => { includeArchived = e.target.checked; loadAll(); } }),
      'Archivées',
    );

    const card = el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('div', { className: 'toolbar-group' }, yearSel, searchInp, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { search = searchInp.value; loadAll(); } }, 'Rechercher'), archChk),
      ),
    );

    if (!classes.length) {
      card.appendChild(emptyState({
        title: 'Aucune classe trouvée',
        description: 'Créez une classe ou initialisez les niveaux et séries par défaut.',
        actionLabel: canManage ? 'Créer une classe' : null,
        onAction: canManage ? () => openClassModal(null, { years, levels, series, classrooms }, loadAll) : null,
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Classe'), el('th', {}, 'Niveau / Série'), el('th', {}, 'Salle'), el('th', { className: 'is-right' }, 'Effectif / Capacité'), el('th', {}, 'Année'), canManage ? el('th', { className: 'is-right' }, 'Actions') : null)),
            el(
              'tbody',
              {},
              classes.map((c) =>
                el(
                  'tr',
                  {},
                  el('td', { style: 'font-weight:600;' }, c.name, c.is_archived ? ' (Archivée)' : ''),
                  el('td', {}, `${c.level_name}${c.series_name ? ` • ${c.series_name}` : ''}`),
                  el('td', { className: 'muted' }, c.classroom_name ? `${c.classroom_code} — ${c.classroom_name}` : 'Non affectée'),
                  el('td', { className: 'is-right mono' }, `${c.enrolled_count} / ${c.capacity}`),
                  el('td', {}, statusBadge(c.academic_year_name, c.academic_year_status === 'ACTIVE' ? 'success' : 'neutral')),
                  canManage
                    ? el(
                        'td',
                        { className: 'is-right' },
                        el(
                          'div',
                          { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openClassModal(c, { years, levels, series, classrooms }, loadAll) }, icon('edit', 14)),
                          el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer',
                            onClick: async () => {
                              const ok = await confirmAction({ title: `Supprimer ${c.name}`, message: `Supprimer la classe « ${c.name} » ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              const done = await runWithForceDeleteConfirm({
                                forceTitle: `Suppression complète de ${c.name}`,
                                actionFn: (force) => apiFetch(`/api/classes/${c.id}?force=${force}`, { method: 'DELETE' }),
                              });
                              if (done) {
                                showToast('Classe supprimée.', 'success');
                                loadAll();
                              }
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

  function renderLevelsTab() {
    const card = el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('h3', { className: 'card-title' }, 'Référentiel des niveaux'),
        canManage ? el('button', { type: 'button', className: 'btn btn-sm', onClick: async () => { await apiFetch('/api/levels/init-defaults', { method: 'POST', body: {} }); showToast('Niveaux standards initialisés.', 'success'); loadAll(); } }, 'Initialiser niveaux par défaut (6e → Tle)') : null,
      ),
      !levels.length
        ? emptyState({ title: 'Aucun niveau défini' })
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Ordre'), el('th', {}, 'Code'), el('th', {}, 'Libellé'), el('th', {}, 'Cycle'), el('th', { className: 'is-right' }, 'Classes'), canManage ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                levels.map((l) =>
                  el(
                    'tr',
                    {},
                    el('td', { className: 'mono' }, String(l.order_index)),
                    el('td', { className: 'mono', style: 'font-weight:600;' }, l.code),
                    el('td', {}, l.name),
                    el('td', {}, l.cycle),
                    el('td', { className: 'is-right mono' }, String(l.classes_count || 0)),
                    canManage
                      ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openLevelModal(l, loadAll) }, icon('edit', 14)),
                          el('button', { type: 'button', className: 'btn btn-danger-ghost btn-icon btn-sm', onClick: async () => {
                            const ok = await confirmAction({ title: 'Supprimer le niveau', message: `Supprimer « ${l.name} » ?`, confirmLabel: 'Supprimer', danger: true });
                            if (!ok) return;
                            await apiFetch(`/api/levels/${l.id}`, { method: 'DELETE' });
                            showToast('Niveau supprimé.', 'success');
                            loadAll();
                          } }, icon('trash', 14)),
                        ))
                      : null,
                  ),
                ),
              ),
            ),
          ),
    );
    container.appendChild(card);
  }

  function renderSeriesTab() {
    const card = el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('h3', { className: 'card-title' }, 'Séries & Filières'),
        canManage ? el('button', { type: 'button', className: 'btn btn-sm', onClick: async () => { await apiFetch('/api/series/init-defaults', { method: 'POST', body: {} }); showToast('Séries standards initialisées.', 'success'); loadAll(); } }, 'Initialiser séries par défaut (GEN, L, ES, S)') : null,
      ),
      !series.length
        ? emptyState({ title: 'Aucune série définie' })
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Nom'), el('th', {}, 'Description'), canManage ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                series.map((s) =>
                  el(
                    'tr',
                    {},
                    el('td', { className: 'mono', style: 'font-weight:600;' }, s.code),
                    el('td', {}, s.name),
                    el('td', { className: 'muted' }, s.description || '—'),
                    canManage
                      ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openSeriesModal(s, loadAll) }, icon('edit', 14)),
                          el('button', { type: 'button', className: 'btn btn-danger-ghost btn-icon btn-sm', onClick: async () => {
                            const ok = await confirmAction({ title: 'Supprimer la série', message: `Supprimer « ${s.name} » ?`, confirmLabel: 'Supprimer', danger: true });
                            if (!ok) return;
                            await apiFetch(`/api/series/${s.id}`, { method: 'DELETE' });
                            showToast('Série supprimée.', 'success');
                            loadAll();
                          } }, icon('trash', 14)),
                        ))
                      : null,
                  ),
                ),
              ),
            ),
          ),
    );
    container.appendChild(card);
  }

  function renderClassroomsTab() {
    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Salles & Laboratoires')),
      !classrooms.length
        ? emptyState({ title: 'Aucune salle enregistrée' })
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Nom'), el('th', {}, 'Bâtiment'), el('th', { className: 'is-right' }, 'Capacité'), el('th', {}, 'État'), canManage ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                classrooms.map((r) =>
                  el(
                    'tr',
                    {},
                    el('td', { className: 'mono', style: 'font-weight:600;' }, r.code),
                    el('td', {}, r.name),
                    el('td', { className: 'muted' }, r.building),
                    el('td', { className: 'is-right mono' }, String(r.capacity)),
                    el('td', {}, r.is_active ? statusBadge('Disponible', 'success') : statusBadge('Inactive', 'neutral')),
                    canManage
                      ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openClassroomModal(r, loadAll) }, icon('edit', 14)),
                          el('button', { type: 'button', className: 'btn btn-danger-ghost btn-icon btn-sm', onClick: async () => {
                            const ok = await confirmAction({ title: 'Supprimer la salle', message: `Supprimer la salle « ${r.name} » ?`, confirmLabel: 'Supprimer', danger: true });
                            if (!ok) return;
                            await apiFetch(`/api/classrooms/${r.id}`, { method: 'DELETE' });
                            showToast('Salle supprimée.', 'success');
                            loadAll();
                          } }, icon('trash', 14)),
                        ))
                      : null,
                  ),
                ),
              ),
            ),
          ),
    );
    container.appendChild(card);
  }

  await loadAll();
}

function openClassModal(existing, { years, levels, series, classrooms }, onSaved) {
  const openYears = years.filter((y) => y.status !== 'CLOSED');
  const yearSel = el('select', { className: 'select', disabled: Boolean(existing) });
  selectOptions(yearSel, existing ? years : openYears, 'id', (y) => y.name);
  yearSel.value = String(existing?.academic_year_id || openYears.find((y) => y.status === 'ACTIVE')?.id || openYears[0]?.id || '');

  const levelSel = el('select', { className: 'select' });
  selectOptions(levelSel, levels, 'id', (l) => `${l.name} (${l.code})`);
  if (existing) levelSel.value = String(existing.level_id);

  const seriesSel = el('select', { className: 'select' });
  selectOptions(seriesSel, series, 'id', (s) => `${s.name} (${s.code})`, 'Aucune série');
  if (existing?.series_id) seriesSel.value = String(existing.series_id);

  const roomSel = el('select', { className: 'select' });
  selectOptions(roomSel, classrooms.filter((r) => r.is_active || r.id === existing?.classroom_id), 'id', (r) => `${r.code} — ${r.name} (${r.capacity} pl.)`, 'Aucune salle fixe');
  if (existing?.classroom_id) roomSel.value = String(existing.classroom_id);

  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: 'Ex: 6ème A ou Terminale S1' });
  const capInp = el('input', { type: 'number', min: '1', className: 'input', value: String(existing?.capacity || 35) });
  const archChk = el('input', { type: 'checkbox', checked: Boolean(existing?.is_archived) });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier la classe ${existing.name}` : 'Nouvelle classe',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom de la classe', nameInp),
      formField('Année scolaire', yearSel),
      formField('Niveau', levelSel),
      formField('Série (optionnel)', seriesSel),
      formField('Salle attribuée', roomSel),
      formField('Capacité max', capInp),
      existing ? el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, archChk, 'Classe archivée')) : null,
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        name: nameInp.value,
        academic_year_id: Number(yearSel.value),
        level_id: Number(levelSel.value),
        series_id: seriesSel.value ? Number(seriesSel.value) : null,
        classroom_id: roomSel.value ? Number(roomSel.value) : null,
        capacity: Number(capInp.value),
        is_archived: archChk.checked,
      };
      if (existing) {
        await apiFetch(`/api/classes/${existing.id}`, { method: 'PUT', body: payload });
        showToast('Classe mise à jour.', 'success');
      } else {
        await apiFetch('/api/classes', { method: 'POST', body: payload });
        showToast('Classe créée.', 'success');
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

function openLevelModal(existing, onSaved) {
  const codeInp = el('input', { className: 'input', value: existing?.code || '', placeholder: '6E' });
  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: 'Sixième (6e)' });
  const cycleSel = el('select', { className: 'select' },
    el('option', { value: 'PRIMAIRE' }, 'Primaire'),
    el('option', { value: 'COLLEGE' }, 'Collège'),
    el('option', { value: 'LYCEE' }, 'Lycée'),
  );
  cycleSel.value = existing?.cycle || 'COLLEGE';
  const orderInp = el('input', { type: 'number', min: '1', className: 'input', value: String(existing?.order_index || 1) });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? 'Modifier le niveau' : 'Nouveau niveau scolaire',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Code', codeInp),
      formField('Ordre d’affichage', orderInp),
      formField('Libellé', nameInp),
      formField('Cycle', cycleSel),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      const payload = { code: codeInp.value, name: nameInp.value, cycle: cycleSel.value, order_index: Number(orderInp.value) };
      if (existing) await apiFetch(`/api/levels/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/levels', { method: 'POST', body: payload });
      showToast('Niveau enregistré.', 'success');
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

function openSeriesModal(existing, onSaved) {
  const codeInp = el('input', { className: 'input', value: existing?.code || '', placeholder: 'S' });
  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: 'Scientifique (S)' });
  const descInp = el('input', { className: 'input', value: existing?.description || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? 'Modifier la série' : 'Nouvelle série',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Code', codeInp),
      formField('Nom', nameInp),
      formField('Description', descInp, true),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      const payload = { code: codeInp.value, name: nameInp.value, description: descInp.value };
      if (existing) await apiFetch(`/api/series/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/series', { method: 'POST', body: payload });
      showToast('Série enregistrée.', 'success');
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

function openClassroomModal(existing, onSaved) {
  const codeInp = el('input', { className: 'input', value: existing?.code || '', placeholder: 'S104' });
  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: 'Salle 104' });
  const bldgInp = el('input', { className: 'input', value: existing?.building || 'Bâtiment principal' });
  const capInp = el('input', { type: 'number', min: '1', className: 'input', value: String(existing?.capacity || 35) });
  const actChk = el('input', { type: 'checkbox', checked: existing ? existing.is_active : true });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? 'Modifier la salle' : 'Nouvelle salle',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Code salle', codeInp),
      formField('Nom', nameInp),
      formField('Bâtiment', bldgInp),
      formField('Capacité', capInp),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, actChk, 'Salle active et utilisable')),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      const payload = { code: codeInp.value, name: nameInp.value, building: bldgInp.value, capacity: Number(capInp.value), is_active: actChk.checked };
      if (existing) await apiFetch(`/api/classrooms/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/classrooms', { method: 'POST', body: payload });
      showToast('Salle enregistrée.', 'success');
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
