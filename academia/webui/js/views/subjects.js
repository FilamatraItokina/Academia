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

export async function renderSubjects(container, { actor }) {
  const canWrite = hasPerm(actor, 'subjects:write');
  let activeTab = 'curriculum';
  let search = '';
  let activeOnly = false;
  let selectedClassId = '';

  let subjects = [];
  let classes = [];
  let teachers = [];
  let curriculumData = null;

  async function loadAll() {
    const qs = new URLSearchParams({ search, active_only: String(activeOnly) });
    [subjects, classes, teachers] = await Promise.all([
      apiFetch(`/api/subjects?${qs.toString()}`),
      apiFetch('/api/classes?include_archived=false'),
      hasPerm(actor, 'teachers:read') ? apiFetch('/api/teachers?active_only=true') : Promise.resolve([]),
    ]);
    if (!selectedClassId && classes.length) selectedClassId = String(classes[0].id);
    if (selectedClassId) {
      try {
        curriculumData = await apiFetch(`/api/classes/${selectedClassId}/curriculum`);
      } catch {
        curriculumData = null;
      }
    }
    render();
  }

  function render() {
    clearNode(container);
    const tabs = el(
      'div',
      { className: 'tabs' },
      el('button', { type: 'button', className: `tab-btn ${activeTab === 'curriculum' ? 'is-active' : ''}`, onClick: () => { activeTab = 'curriculum'; render(); } }, 'Programme par classe'),
      el('button', { type: 'button', className: `tab-btn ${activeTab === 'catalog' ? 'is-active' : ''}`, onClick: () => { activeTab = 'catalog'; render(); } }, `Catalogue des matières (${subjects.length})`),
    );

    const actions = [tabs];
    if (canWrite) {
      if (activeTab === 'catalog') {
        actions.push(el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openSubjectModal(null, loadAll) }, icon('plus', 15), 'Nouvelle matière'));
      } else if (selectedClassId && curriculumData?.class_info?.academic_year_status !== 'CLOSED') {
        actions.push(
          el('button', { type: 'button', className: 'btn', onClick: () => openCopyCurriculumModal(Number(selectedClassId), classes, loadAll) }, icon('copy', 15), 'Copier d’une classe'),
          el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openAssignSubjectModal(Number(selectedClassId), null, subjects, teachers, loadAll) }, icon('plus', 15), 'Affecter matière'),
        );
      }
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Matières & Programmes'),
          el('p', { className: 'page-subtitle' }, 'Catalogue disciplinaire, coefficients, volumes horaires hebdomadaires et enseignants affectés.'),
        ),
        el('div', { className: 'page-actions' }, actions),
      ),
    );

    if (activeTab === 'curriculum') renderCurriculumTab();
    else renderCatalogTab();
  }

  function renderCurriculumTab() {
    const classSel = el('select', { className: 'select input-sm' });
    selectOptions(classSel, classes, 'id', (c) => `${c.name} (${c.academic_year_name})`);
    classSel.value = selectedClassId;
    classSel.addEventListener('change', () => { selectedClassId = classSel.value; loadAll(); });

    const summary = curriculumData?.summary;
    const isClosed = curriculumData?.class_info?.academic_year_status === 'CLOSED';
    const items = curriculumData?.items || [];

    const card = el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('div', { className: 'toolbar-group' }, classSel),
        summary
          ? el('div', { className: 'muted mono', style: 'font-size:12px;' }, `${summary.subject_count} matière(s) • Coeff. total : ${summary.total_coefficient} • ${summary.total_weekly_hours}h/sem`)
          : null,
      ),
    );

    if (!classes.length || !curriculumData) {
      card.appendChild(emptyState({ title: 'Aucune classe disponible', description: 'Créez d’abord une classe pour configurer son programme.' }));
    } else if (!items.length) {
      card.appendChild(emptyState({
        title: `Programme vide pour ${curriculumData.class_info.name}`,
        description: 'Ajoutez des matières ou copiez le programme d’une autre classe.',
        actionLabel: canWrite && !isClosed ? 'Affecter une matière' : null,
        onAction: canWrite && !isClosed ? () => openAssignSubjectModal(Number(selectedClassId), null, subjects, teachers, loadAll) : null,
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Matière'), el('th', {}, 'Enseignant'), el('th', { className: 'is-right' }, 'Coeff.'), el('th', { className: 'is-right' }, 'Heures/sem'), el('th', {}, 'Statut'), canWrite && !isClosed ? el('th', { className: 'is-right' }, 'Actions') : null)),
            el(
              'tbody',
              {},
              items.map((it) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono' }, it.subject_code),
                  el('td', { style: 'font-weight:600;' }, it.subject_name),
                  el('td', {}, it.teacher_full_name || el('span', { className: 'muted' }, 'Non assigné')),
                  el('td', { className: 'is-right mono' }, String(it.coefficient)),
                  el('td', { className: 'is-right mono' }, `${it.weekly_hours}h`),
                  el('td', {}, it.is_optional ? statusBadge('Optionnelle', 'info') : statusBadge('Obligatoire', 'neutral')),
                  canWrite && !isClosed
                    ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                        el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openAssignSubjectModal(Number(selectedClassId), it, subjects, teachers, loadAll) }, icon('edit', 14)),
                        el('button', {
                          type: 'button',
                          className: 'btn btn-danger-ghost btn-icon btn-sm',
                          onClick: async () => {
                            const ok = await confirmAction({ title: 'Retirer du programme', message: `Retirer « ${it.subject_name} » de cette classe ?`, confirmLabel: 'Retirer', danger: true });
                            if (!ok) return;
                            await apiFetch(`/api/class-subjects/${it.id}`, { method: 'DELETE' });
                            showToast('Matière retirée du programme.', 'success');
                            loadAll();
                          },
                        }, icon('trash', 14)),
                      ))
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

  function renderCatalogTab() {
    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:220px;', value: search, placeholder: 'Code, nom ou département…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { search = searchInp.value; loadAll(); } });
    const actChk = el('label', { className: 'checkbox-row', style: 'font-size:12px;' },
      el('input', { type: 'checkbox', checked: activeOnly, onChange: (e) => { activeOnly = e.target.checked; loadAll(); } }),
      'Actives uniquement',
    );

    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('div', { className: 'toolbar-group' }, searchInp, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { search = searchInp.value; loadAll(); } }, 'Filtrer'), actChk)),
      !subjects.length
        ? emptyState({ title: 'Aucune matière dans le catalogue' })
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Intitulé'), el('th', {}, 'Département'), el('th', { className: 'is-right' }, 'Coeff. défaut'), el('th', { className: 'is-right' }, 'Classes'), el('th', {}, 'État'), canWrite ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                subjects.map((s) =>
                  el(
                    'tr',
                    {},
                    el('td', { className: 'mono', style: 'font-weight:600;' }, s.code),
                    el('td', {}, s.name),
                    el('td', { className: 'muted' }, s.department),
                    el('td', { className: 'is-right mono' }, String(s.default_coefficient)),
                    el('td', { className: 'is-right mono' }, String(s.assigned_classes_count || 0)),
                    el('td', {}, s.is_active ? statusBadge('Active', 'success') : statusBadge('Archivée', 'neutral')),
                    canWrite
                      ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openSubjectModal(s, loadAll) }, icon('edit', 14)),
                          el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            onClick: async () => {
                              const ok = await confirmAction({ title: `Supprimer ${s.name}`, message: `Supprimer la matière « ${s.name} » ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              const done = await runWithForceDeleteConfirm({
                                forceTitle: `Suppression complète de ${s.name}`,
                                actionFn: (force) => apiFetch(`/api/subjects/${s.id}?force=${force}`, { method: 'DELETE' }),
                              });
                              if (done) {
                                showToast('Matière supprimée.', 'success');
                                loadAll();
                              }
                            },
                          }, icon('trash', 14)),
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

function openSubjectModal(existing, onSaved) {
  const codeInp = el('input', { className: 'input', value: existing?.code || '', placeholder: 'MATH' });
  const nameInp = el('input', { className: 'input', value: existing?.name || '', placeholder: 'Mathématiques' });
  const deptInp = el('input', { className: 'input', value: existing?.department || 'Sciences', placeholder: 'Sciences / Lettres' });
  const coeffInp = el('input', { type: 'number', step: '0.5', min: '0.5', className: 'input', value: String(existing?.default_coefficient || 2) });
  const descInp = el('textarea', { className: 'textarea', value: existing?.description || '' });
  const actChk = el('input', { type: 'checkbox', checked: existing ? existing.is_active : true });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier ${existing.name}` : 'Nouvelle matière',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Code', codeInp),
      formField('Coefficient par défaut', coeffInp),
      formField('Intitulé', nameInp),
      formField('Département', deptInp),
      formField('Description', descInp, true),
      existing ? el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, actChk, 'Matière active')) : null,
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        code: codeInp.value,
        name: nameInp.value,
        department: deptInp.value,
        default_coefficient: Number(coeffInp.value),
        description: descInp.value,
        is_active: actChk.checked,
      };
      if (existing) await apiFetch(`/api/subjects/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/subjects', { method: 'POST', body: payload });
      showToast('Matière enregistrée.', 'success');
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

function openAssignSubjectModal(classId, existing, subjects, teachers, onSaved) {
  const activeSubjects = subjects.filter((s) => s.is_active || s.id === existing?.subject_id);
  const subSel = el('select', { className: 'select', disabled: Boolean(existing) });
  selectOptions(subSel, activeSubjects, 'id', (s) => `${s.name} (${s.code})`);
  if (existing) subSel.value = String(existing.subject_id);

  const teacherSel = el('select', { className: 'select' });
  selectOptions(teacherSel, teachers, 'id', (t) => `${t.last_name} ${t.first_name} (${t.specialty})`, 'Non assigné');
  if (existing?.teacher_id) teacherSel.value = String(existing.teacher_id);

  const coeffInp = el('input', { type: 'number', step: '0.5', min: '0.5', className: 'input', value: String(existing?.coefficient || 2) });
  const hoursInp = el('input', { type: 'number', step: '0.5', min: '0.5', className: 'input', value: String(existing?.weekly_hours || 3) });
  const optChk = el('input', { type: 'checkbox', checked: Boolean(existing?.is_optional) });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Mettre à jour' : 'Affecter');

  const modal = openModal({
    title: existing ? `Modifier ${existing.subject_name}` : 'Affecter une matière à la classe',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Matière', subSel, true),
      formField('Enseignant responsable', teacherSel, true),
      formField('Coefficient', coeffInp),
      formField('Volume horaire hebdomadaire (h)', hoursInp),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, optChk, 'Matière optionnelle')),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        subject_id: Number(subSel.value),
        teacher_id: teacherSel.value ? Number(teacherSel.value) : null,
        coefficient: Number(coeffInp.value),
        weekly_hours: Number(hoursInp.value),
        is_optional: optChk.checked,
      };
      if (existing) await apiFetch(`/api/class-subjects/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch(`/api/classes/${classId}/curriculum`, { method: 'POST', body: payload });
      showToast('Programme mis à jour.', 'success');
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

function openCopyCurriculumModal(targetClassId, classes, onSaved) {
  const others = classes.filter((c) => c.id !== targetClassId);
  const srcSel = el('select', { className: 'select' });
  selectOptions(srcSel, others, 'id', (c) => `${c.name} (${c.academic_year_name})`);
  const incTeachers = el('input', { type: 'checkbox', checked: true });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const runBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Copier le programme');

  const modal = openModal({
    title: 'Copier le programme depuis une autre classe',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Classe source', srcSel, true),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, incTeachers, 'Conserver également les enseignants assignés')),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), runBtn],
  });

  runBtn.addEventListener('click', async () => {
    if (!srcSel.value) return;
    runBtn.disabled = true;
    try {
      const res = await apiFetch(`/api/classes/${targetClassId}/curriculum/copy`, {
        method: 'POST',
        body: { source_class_id: Number(srcSel.value), include_teachers: incTeachers.checked },
      });
      showToast(`${res.copied_count} matière(s) copiée(s) depuis ${res.source_class_name}.`, 'success');
      modal.close();
      onSaved();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      runBtn.disabled = false;
    }
  });
}
