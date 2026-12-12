import { apiFetch, buildMediaUrl, readFileAsBase64, readFileAsText, saveExport } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  emptyState,
  formField,
  icon,
  initials,
  openModal,
  runWithForceDeleteConfirm,
  selectOptions,
  showToast,
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderStudents(container, { actor, context }) {
  const canWrite = hasPerm(actor, 'students:write');
  let state = {
    search: '',
    academic_year_id: '',
    class_id: '',
    include_archived: false,
    limit: 30,
    offset: 0,
    selectedId: context?.studentId || null,
  };

  let years = [];
  let classes = [];

  async function initMeta() {
    [years, classes] = await Promise.all([
      apiFetch('/api/academic-years'),
      apiFetch('/api/classes?include_archived=false'),
    ]);
  }

  async function loadList() {
    const qs = new URLSearchParams({
      search: state.search,
      include_archived: String(state.include_archived),
      limit: String(state.limit),
      offset: String(state.offset),
    });
    if (state.academic_year_id) qs.set('academic_year_id', state.academic_year_id);
    if (state.class_id) qs.set('class_id', state.class_id);

    const res = await apiFetch(`/api/students?${qs.toString()}`);
    if (!state.selectedId && res.items.length) {
      state.selectedId = res.items[0].id;
    }
    let dossier = null;
    if (state.selectedId) {
      try {
        dossier = await apiFetch(`/api/students/${state.selectedId}`);
      } catch {
        state.selectedId = null;
      }
    }
    render(res, dossier);
  }

  function render(listRes, dossier) {
    clearNode(container);

    const exportBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn',
        onClick: async () => {
          const filters = {
            search: state.search,
            academic_year_id: state.academic_year_id ? Number(state.academic_year_id) : null,
            class_id: state.class_id ? Number(state.class_id) : null,
            include_archived: state.include_archived,
          };
          const qs = new URLSearchParams({
            search: state.search,
            include_archived: String(state.include_archived),
          });
          if (state.academic_year_id) qs.set('academic_year_id', state.academic_year_id);
          if (state.class_id) qs.set('class_id', state.class_id);
          const r = await saveExport({
            bridgeCall: (bridge, tok) => bridge.save_students_csv(tok, filters),
            httpPath: `/api/students/export-csv?${qs.toString()}`,
            fallbackFilename: 'eleves_academia.csv',
          });
          if (!r?.cancelled) showToast('Export CSV des élèves généré.', 'success');
        },
      },
      icon('download', 15),
      'Exporter CSV',
    );

    const actions = [exportBtn];
    if (canWrite) {
      actions.push(
        el('button', { type: 'button', className: 'btn', onClick: () => openCsvImportModal(years, classes, loadList) }, icon('upload', 15), 'Importer CSV'),
        el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openStudentModal(null, { years, classes }, (created) => { state.selectedId = created.id; loadList(); }) }, icon('plus', 15), 'Nouvel élève'),
      );
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Élèves & Dossiers scolaires'),
          el('p', { className: 'page-subtitle' }, `${listRes.total} dossier(s) correspondant aux critères.`),
        ),
        el('div', { className: 'page-actions' }, actions),
      ),
    );

    // Barre filtres
    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:220px;', value: state.search, placeholder: 'Nom, prénom, matricule, e-mail…' });
    searchInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        state.search = searchInp.value;
        state.offset = 0;
        loadList();
      }
    });

    const yearSel = el('select', { className: 'select input-sm' });
    selectOptions(yearSel, years, 'id', (y) => y.name, 'Toutes les années');
    yearSel.value = state.academic_year_id;
    yearSel.addEventListener('change', () => { state.academic_year_id = yearSel.value; state.offset = 0; loadList(); });

    const classSel = el('select', { className: 'select input-sm' });
    selectOptions(classSel, classes, 'id', (c) => `${c.name} (${c.academic_year_name})`, 'Toutes les classes');
    classSel.value = state.class_id;
    classSel.addEventListener('change', () => { state.class_id = classSel.value; state.offset = 0; loadList(); });

    const archChk = el('label', { className: 'checkbox-row', style: 'font-size:12px;' },
      el('input', { type: 'checkbox', checked: state.include_archived, onChange: (e) => { state.include_archived = e.target.checked; state.offset = 0; loadList(); } }),
      'Archivés',
    );

    const listCard = el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('div', { className: 'toolbar-group' }, searchInp, yearSel, classSel, archChk, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { state.search = searchInp.value; state.offset = 0; loadList(); } }, 'Filtrer')),
      ),
    );

    if (!listRes.items.length) {
      listCard.appendChild(emptyState({
        title: 'Aucun élève trouvé',
        description: 'Modifiez vos filtres ou inscrivez un nouvel élève.',
        actionLabel: canWrite ? 'Créer un élève' : null,
        onAction: canWrite ? () => openStudentModal(null, { years, classes }, (c) => { state.selectedId = c.id; loadList(); }) : null,
      }));
    } else {
      listCard.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Matricule'), el('th', {}, 'Élève'), el('th', {}, 'Classe actuelle'), el('th', {}, 'État'))),
            el(
              'tbody',
              {},
              listRes.items.map((st) => {
                const enr = st.current_enrollment;
                return el(
                  'tr',
                  {
                    className: st.id === state.selectedId ? 'is-selected' : '',
                    style: 'cursor:pointer;',
                    onClick: () => {
                      state.selectedId = st.id;
                      loadList();
                    },
                  },
                  el('td', { className: 'mono' }, st.matricule),
                  el('td', {}, el('div', { style: 'font-weight:600;' }, `${st.last_name} ${st.first_name}`), el('div', { className: 'muted', style: 'font-size:11.5px;' }, `Né(e) le ${st.date_of_birth}`)),
                  el('td', {}, enr ? `${enr.class_name} (${enr.academic_year_name})` : el('span', { className: 'muted' }, 'Non inscrit')),
                  el('td', {}, st.is_archived ? statusBadge('Archivé', 'neutral') : statusBadge('Actif', 'success')),
                );
              }),
            ),
          ),
        ),
      );

      // Pagination
      const pageCount = Math.max(1, Math.ceil(listRes.total / state.limit));
      const curPage = Math.floor(state.offset / state.limit) + 1;
      if (pageCount > 1) {
        listCard.appendChild(
          el(
            'div',
            { className: 'card-header', style: 'border-top:1px solid var(--border-hairline);border-bottom:0;' },
            el('span', { className: 'muted', style: 'font-size:12px;' }, `Page ${curPage} / ${pageCount}`),
            el(
              'div',
              { className: 'toolbar-group' },
              el('button', { type: 'button', className: 'btn btn-sm', disabled: state.offset <= 0, onClick: () => { state.offset = Math.max(0, state.offset - state.limit); loadList(); } }, 'Précédent'),
              el('button', { type: 'button', className: 'btn btn-sm', disabled: state.offset + state.limit >= listRes.total, onClick: () => { state.offset += state.limit; loadList(); } }, 'Suivant'),
            ),
          ),
        );
      }
    }

    const dossierCard = buildDossierPanel(dossier);
    container.appendChild(el('div', { className: 'split-layout' }, listCard, dossierCard));
  }

  function buildDossierPanel(dossier) {
    if (!dossier) {
      return el('div', { className: 'card' }, emptyState({ title: 'Dossier élève', description: 'Sélectionnez un élève dans la liste pour afficher son dossier complet, ses inscriptions et ses responsables.' }));
    }

    const photoNode = dossier.photo_url
      ? el('img', { className: 'student-photo', src: buildMediaUrl(`/api/students/${dossier.id}/photo`), alt: dossier.matricule })
      : el('div', { className: 'student-photo-placeholder' }, initials(dossier.first_name, dossier.last_name));

    const headerActions = [];
    if (canWrite) {
      headerActions.push(
        el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openStudentModal(dossier, { years, classes }, () => loadList()) }, icon('edit', 13), 'Modifier'),
        el('button', {
          type: 'button',
          className: 'btn btn-danger-ghost btn-sm',
          onClick: async () => {
            const ok = await confirmAction({
              title: `Supprimer ${dossier.last_name} ${dossier.first_name}`,
              message: `Supprimer définitivement le dossier ${dossier.matricule} ?`,
              confirmLabel: 'Supprimer',
              danger: true,
            });
            if (!ok) return;
            const done = await runWithForceDeleteConfirm({
              forceTitle: `Suppression complète (${dossier.matricule})`,
              actionFn: (force) => apiFetch(`/api/students/${dossier.id}?force=${force}`, { method: 'DELETE' }),
            });
            if (done) {
              showToast('Dossier élève supprimé.', 'success');
              state.selectedId = null;
              loadList();
            }
          },
        }, icon('trash', 13)),
      );
    }

    const enrollmentsBlock = el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:8px;' },
      el(
        'div',
        { style: 'display:flex;align-items:center;justify-content:space-between;' },
        el('strong', { style: 'font-size:12.5px;' }, 'Inscriptions'),
        canWrite && !dossier.is_archived
          ? el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openEnrollmentModal(dossier, null, { years, classes }, loadList) }, '+ Inscrire')
          : null,
      ),
      !dossier.enrollments.length
        ? el('div', { className: 'muted', style: 'font-size:12px;' }, 'Aucune inscription enregistrée.')
        : dossier.enrollments.map((enr) =>
            el(
              'div',
              { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border:1px solid var(--border-hairline);border-radius:6px;font-size:12px;' },
              el('div', {}, el('div', { style: 'font-weight:600;' }, `${enr.class_name} (${enr.academic_year_name})`), el('div', { className: 'muted' }, `${enr.level_name} • ${enr.status}`)),
              canWrite && enr.academic_year_status !== 'CLOSED'
                ? el('div', { className: 'row-actions' },
                    el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openEnrollmentModal(dossier, enr, { years, classes }, loadList) }, icon('edit', 13)),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-danger-ghost btn-icon btn-sm',
                      title: 'Supprimer',
                      onClick: async () => {
                        const ok = await confirmAction({ title: 'Supprimer l’inscription', message: `Retirer l’inscription en ${enr.class_name} ?`, confirmLabel: 'Supprimer', danger: true });
                        if (!ok) return;
                        await apiFetch(`/api/enrollments/${enr.id}`, { method: 'DELETE' });
                        showToast('Inscription supprimée.', 'success');
                        loadList();
                      },
                    }, icon('trash', 13)),
                  )
                : null,
            ),
          ),
    );

    const guardiansBlock = el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:6px;' },
      el('strong', { style: 'font-size:12.5px;' }, 'Parents / Responsables'),
      !dossier.guardians.length
        ? el('div', { className: 'muted', style: 'font-size:12px;' }, 'Aucun responsable associé.')
        : dossier.guardians.map((g) =>
            el(
              'div',
              { style: 'padding:7px 9px;border:1px solid var(--border-hairline);border-radius:6px;font-size:12px;' },
              el('div', { style: 'font-weight:600;' }, `${g.last_name} ${g.first_name}${g.is_primary_contact ? ' (Principal)' : ''}`),
              el('div', { className: 'muted' }, `${g.phone}${g.email ? ` • ${g.email}` : ''}`),
            ),
          ),
    );

    return el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Dossier élève'), el('div', { className: 'toolbar-group' }, headerActions)),
      el(
        'div',
        { className: 'card-body', style: 'display:flex;flex-direction:column;gap:16px;' },
        el(
          'div',
          { className: 'dossier-head' },
          photoNode,
          el(
            'div',
            { style: 'min-width:0;' },
            el('div', { style: 'font-weight:700;font-size:15px;' }, `${dossier.last_name} ${dossier.first_name}`),
            el('div', { className: 'mono muted', style: 'font-size:12px;' }, `${dossier.matricule} • ${dossier.gender === 'F' ? 'Féminin' : 'Masculin'}`),
          ),
        ),
        el(
          'div',
          { className: 'kv-list' },
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Naissance'), el('span', { className: 'kv-val' }, `${dossier.date_of_birth}${dossier.place_of_birth ? ` (${dossier.place_of_birth})` : ''}`)),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Téléphone'), el('span', { className: 'kv-val' }, dossier.phone || '—')),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'E-mail'), el('span', { className: 'kv-val' }, dossier.email || '—')),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Adresse'), el('span', { className: 'kv-val' }, dossier.address || '—')),
          dossier.medical_notes ? el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Notes médicales'), el('span', { className: 'kv-val' }, dossier.medical_notes)) : null,
        ),
        enrollmentsBlock,
        guardiansBlock,
      ),
    );
  }

  await initMeta();
  await loadList();
}

function openStudentModal(existing, { years, classes }, onSaved) {
  const firstName = el('input', { className: 'input', value: existing?.first_name || '' });
  const lastName = el('input', { className: 'input', value: existing?.last_name || '' });
  const gender = el('select', { className: 'select' }, el('option', { value: 'M' }, 'Masculin (M)'), el('option', { value: 'F' }, 'Féminin (F)'));
  gender.value = existing?.gender || 'M';
  const dob = el('input', { type: 'date', className: 'input', value: existing?.date_of_birth || '2012-01-01' });
  const pob = el('input', { className: 'input', value: existing?.place_of_birth || '' });
  const nat = el('input', { className: 'input', value: existing?.nationality || '' });
  const phone = el('input', { className: 'input', value: existing?.phone || '' });
  const email = el('input', { className: 'input', type: 'email', value: existing?.email || '' });
  const address = el('input', { className: 'input', value: existing?.address || '' });
  const medical = el('textarea', { className: 'textarea', value: existing?.medical_notes || '' });
  const matricule = el('input', { className: 'input', value: existing?.matricule || '', placeholder: 'Auto-généré si vide', disabled: Boolean(existing) });
  const isArchived = el('input', { type: 'checkbox', checked: Boolean(existing?.is_archived) });

  const photoInput = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', className: 'input', style: 'padding-top:4px;' });
  const removePhoto = el('input', { type: 'checkbox', checked: false });

  // Inscription initiale à la création
  const openYears = years.filter((y) => y.status !== 'CLOSED');
  const initYearSel = el('select', { className: 'select' });
  selectOptions(initYearSel, openYears, 'id', (y) => y.name, 'Ne pas inscrire maintenant');
  const activeY = openYears.find((y) => y.status === 'ACTIVE');
  if (activeY) initYearSel.value = String(activeY.id);

  const initClassSel = el('select', { className: 'select' });
  const syncInitClasses = () => {
    const filtered = classes.filter((c) => String(c.academic_year_id) === initYearSel.value);
    selectOptions(initClassSel, filtered, 'id', (c) => `${c.name} (${c.enrolled_count}/${c.capacity})`, 'Choisir une classe');
  };
  initYearSel.addEventListener('change', syncInitClasses);
  syncInitClasses();

  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer l’élève');

  const modal = openModal({
    title: existing ? `Modifier ${existing.last_name} ${existing.first_name}` : 'Nouveau dossier élève',
    large: true,
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom', lastName),
      formField('Prénom', firstName),
      formField('Sexe', gender),
      formField('Date de naissance', dob),
      formField('Lieu de naissance', pob),
      formField('Nationalité', nat),
      formField('Téléphone', phone),
      formField('E-mail', email),
      formField('Matricule', matricule),
      formField('Photo d’identité (PNG/JPG)', photoInput),
      formField('Adresse', address, true),
      formField('Notes médicales / Allergies', medical, true),
      existing
        ? el('div', { className: 'form-field is-full', style: 'flex-direction:row;gap:18px;' },
            el('label', { className: 'checkbox-row' }, isArchived, 'Dossier archivé'),
            existing.photo_url ? el('label', { className: 'checkbox-row' }, removePhoto, 'Supprimer la photo actuelle') : null,
          )
        : formField('Année d’inscription initiale', initYearSel),
      !existing ? formField('Classe d’affectation', initClassSel) : null,
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        first_name: firstName.value,
        last_name: lastName.value,
        gender: gender.value,
        date_of_birth: dob.value,
        place_of_birth: pob.value,
        nationality: nat.value,
        address: address.value,
        phone: phone.value,
        email: email.value,
        medical_notes: medical.value,
      };
      if (!existing && matricule.value.trim()) payload.matricule = matricule.value.trim();
      if (existing) {
        payload.is_archived = isArchived.checked;
        if (removePhoto.checked) payload.remove_photo = true;
      } else if (initYearSel.value && initClassSel.value) {
        payload.initial_enrollment = {
          academic_year_id: Number(initYearSel.value),
          class_id: Number(initClassSel.value),
        };
      }
      const file = photoInput.files?.[0];
      if (file) {
        payload.photo_base64 = await readFileAsBase64(file);
        const dot = file.name.lastIndexOf('.');
        payload.photo_ext = dot >= 0 ? file.name.slice(dot) : '.png';
      }

      const res = existing
        ? await apiFetch(`/api/students/${existing.id}`, { method: 'PUT', body: payload })
        : await apiFetch('/api/students', { method: 'POST', body: payload });
      showToast(existing ? 'Dossier mis à jour.' : 'Élève créé.', 'success');
      modal.close();
      onSaved(res);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function openEnrollmentModal(dossier, existing, { years, classes }, onSaved) {
  const openYears = years.filter((y) => y.status !== 'CLOSED');
  const yearSel = el('select', { className: 'select', disabled: Boolean(existing) });
  selectOptions(yearSel, existing ? years : openYears, 'id', (y) => y.name);
  yearSel.value = String(existing?.academic_year_id || openYears.find((y) => y.status === 'ACTIVE')?.id || openYears[0]?.id || '');

  const classSel = el('select', { className: 'select' });
  const syncClasses = () => {
    const filtered = classes.filter((c) => String(c.academic_year_id) === yearSel.value);
    selectOptions(classSel, filtered, 'id', (c) => `${c.name} (${c.enrolled_count}/${c.capacity})`);
    if (existing && String(existing.academic_year_id) === yearSel.value) classSel.value = String(existing.class_id);
  };
  yearSel.addEventListener('change', syncClasses);
  syncClasses();

  const statusSel = el('select', { className: 'select' },
    el('option', { value: 'ACTIVE' }, 'Active'),
    el('option', { value: 'TRANSFERRED' }, 'Transféré'),
    el('option', { value: 'WITHDRAWN' }, 'Radié / Parti'),
  );
  statusSel.value = existing?.status || 'ACTIVE';
  const notesInp = el('input', { className: 'input', value: existing?.notes || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Mettre à jour' : 'Inscrire');

  const modal = openModal({
    title: existing ? `Modifier inscription — ${dossier.last_name}` : `Nouvelle inscription — ${dossier.last_name}`,
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Année scolaire', yearSel),
      formField('Classe', classSel),
      existing ? formField('Statut', statusSel) : null,
      formField('Notes', notesInp, true),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      if (existing) {
        await apiFetch(`/api/enrollments/${existing.id}`, {
          method: 'PUT',
          body: { class_id: Number(classSel.value), status: statusSel.value, notes: notesInp.value },
        });
      } else {
        await apiFetch(`/api/students/${dossier.id}/enrollments`, {
          method: 'POST',
          body: { academic_year_id: Number(yearSel.value), class_id: Number(classSel.value), notes: notesInp.value },
        });
      }
      showToast('Inscription enregistrée.', 'success');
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

function openCsvImportModal(years, classes, onDone) {
  const openYears = years.filter((y) => y.status !== 'CLOSED');
  const yearSel = el('select', { className: 'select' });
  selectOptions(yearSel, openYears, 'id', (y) => y.name, 'Sans inscription automatique');
  const classSel = el('select', { className: 'select' });
  const sync = () => {
    const filtered = classes.filter((c) => String(c.academic_year_id) === yearSel.value);
    selectOptions(classSel, filtered, 'id', (c) => c.name, 'Aucune classe');
  };
  yearSel.addEventListener('change', sync);
  sync();

  const fileInp = el('input', { type: 'file', accept: '.csv,text/csv', className: 'input', style: 'padding-top:4px;' });
  const resultBox = el('div', { style: 'font-size:12.5px;' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const runBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Lancer l’import');

  const modal = openModal({
    title: 'Importer des élèves par CSV',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full muted', style: 'font-size:12px;' }, 'Colonnes attendues : Nom ; Prénom ; Date de naissance (AAAA-MM-JJ) ; Sexe ; Téléphone ; Email ; Adresse.'),
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Fichier CSV (UTF-8)', fileInp, true),
      formField('Année (optionnel)', yearSel),
      formField('Classe (optionnel)', classSel),
      el('div', { className: 'form-field is-full' }, resultBox),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Fermer'), runBtn],
  });

  runBtn.addEventListener('click', async () => {
    const file = fileInp.files?.[0];
    if (!file) {
      errBox.textContent = 'Sélectionnez un fichier CSV.';
      errBox.style.display = 'block';
      return;
    }
    runBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const csvText = await readFileAsText(file);
      const res = await apiFetch('/api/students/import-csv', {
        method: 'POST',
        body: {
          csv_content: csvText,
          academic_year_id: yearSel.value ? Number(yearSel.value) : null,
          class_id: classSel.value ? Number(classSel.value) : null,
        },
      });
      resultBox.textContent = `Import terminé : ${res.imported} créé(s), ${res.failed} erreur(s).`;
      showToast(`${res.imported} élève(s) importé(s).`, 'success');
      onDone();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      runBtn.disabled = false;
    }
  });
}
