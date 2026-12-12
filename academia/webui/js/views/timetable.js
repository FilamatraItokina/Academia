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
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

const DAYS = [
  { id: 1, label: 'Lundi' },
  { id: 2, label: 'Mardi' },
  { id: 3, label: 'Mercredi' },
  { id: 4, label: 'Jeudi' },
  { id: 5, label: 'Vendredi' },
  { id: 6, label: 'Samedi' },
];

const START_HOUR = 7;
const END_HOUR = 20;
const PX_PER_HOUR = 46;

function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '08:00').split(':').map(Number);
  return h * 60 + m;
}

export async function renderTimetable(container, { actor, context }) {
  const canManage = hasPerm(actor, 'timetables:manage');
  const isStaff = canManage || hasPerm(actor, 'students:read') || hasPerm(actor, 'classes:read');
  let mode = context?.mode || (isStaff ? 'class' : 'my');
  let displayStyle = 'grid';

  let classes = [];
  let teachers = [];
  let classrooms = [];
  let selectedClassId = context?.classId ? String(context.classId) : '';
  let selectedTeacherId = context?.teacherId ? String(context.teacherId) : '';
  let selectedClassroomId = '';
  let currentData = null;

  async function loadMeta() {
    const [cls, tch, rms] = await Promise.all([
      hasPerm(actor, 'classes:read') ? apiFetch('/api/classes?include_archived=false') : Promise.resolve([]),
      hasPerm(actor, 'teachers:read') ? apiFetch('/api/teachers?active_only=true') : Promise.resolve([]),
      hasPerm(actor, 'classes:read') ? apiFetch('/api/classrooms') : Promise.resolve([]),
    ]);
    classes = cls;
    teachers = tch;
    classrooms = rms;
    if (!selectedClassId && classes.length) selectedClassId = String(classes[0].id);
    if (!selectedTeacherId && teachers.length) selectedTeacherId = String(teachers[0].id);
    if (!selectedClassroomId && classrooms.length) selectedClassroomId = String(classrooms[0].id);
  }

  async function loadView() {
    if (mode === 'class' && selectedClassId) {
      currentData = await apiFetch(`/api/timetables/class/${selectedClassId}`);
    } else if (mode === 'teacher' && selectedTeacherId) {
      currentData = await apiFetch(`/api/timetables/teacher/${selectedTeacherId}`);
    } else if (mode === 'classroom' && selectedClassroomId) {
      currentData = await apiFetch(`/api/timetables/classroom/${selectedClassroomId}`);
    } else {
      currentData = await apiFetch('/api/timetables/my');
    }
    render();
  }

  function render() {
    clearNode(container);

    const modeTabs = el(
      'div',
      { className: 'tabs' },
      isStaff && classes.length ? el('button', { type: 'button', className: `tab-btn ${mode === 'class' ? 'is-active' : ''}`, onClick: () => { mode = 'class'; loadView(); } }, 'Par classe') : null,
      isStaff && teachers.length ? el('button', { type: 'button', className: `tab-btn ${mode === 'teacher' ? 'is-active' : ''}`, onClick: () => { mode = 'teacher'; loadView(); } }, 'Par enseignant') : null,
      isStaff && classrooms.length ? el('button', { type: 'button', className: `tab-btn ${mode === 'classroom' ? 'is-active' : ''}`, onClick: () => { mode = 'classroom'; loadView(); } }, 'Par salle') : null,
      el('button', { type: 'button', className: `tab-btn ${mode === 'my' ? 'is-active' : ''}`, onClick: () => { mode = 'my'; loadView(); } }, 'Mon emploi du temps'),
    );

    const actions = [modeTabs];
    const isClosed = mode === 'class' && currentData?.class_info?.academic_year_status === 'CLOSED';
    if (canManage && mode === 'class' && selectedClassId && !isClosed) {
      actions.push(
        el('button', { type: 'button', className: 'btn', onClick: () => openCopyTimetableModal(Number(selectedClassId), classes, loadView) }, icon('copy', 14), 'Copier'),
        el('button', {
          type: 'button',
          className: 'btn btn-danger-ghost',
          onClick: async () => {
            const ok = await confirmAction({ title: 'Vider l’emploi du temps', message: 'Supprimer tous les créneaux horaires de cette classe ?', confirmLabel: 'Tout supprimer', danger: true });
            if (!ok) return;
            await apiFetch(`/api/timetables/class/${selectedClassId}/clear`, { method: 'POST', body: {} });
            showToast('Emploi du temps vidé.', 'success');
            loadView();
          },
        }, icon('trash', 14), 'Vider'),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openSlotModal(null, currentData?.curriculum || [], classrooms, loadView),
        }, icon('plus', 15), 'Nouveau créneau'),
      );
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Emplois du temps'),
          el('p', { className: 'page-subtitle' }, currentData?.label || 'Grille hebdomadaire Lundi → Samedi (07:00 – 20:00) avec détection automatique des conflits.'),
        ),
        el('div', { className: 'page-actions' }, actions),
      ),
    );

    // Barre sélecteur + vue grille/liste
    let entitySelect = null;
    if (mode === 'class') {
      entitySelect = el('select', { className: 'select input-sm' });
      selectOptions(entitySelect, classes, 'id', (c) => `${c.name} (${c.academic_year_name})`);
      entitySelect.value = selectedClassId;
      entitySelect.addEventListener('change', () => { selectedClassId = entitySelect.value; loadView(); });
    } else if (mode === 'teacher') {
      entitySelect = el('select', { className: 'select input-sm' });
      selectOptions(entitySelect, teachers, 'id', (t) => `${t.last_name} ${t.first_name} — ${t.specialty}`);
      entitySelect.value = selectedTeacherId;
      entitySelect.addEventListener('change', () => { selectedTeacherId = entitySelect.value; loadView(); });
    } else if (mode === 'classroom') {
      entitySelect = el('select', { className: 'select input-sm' });
      selectOptions(entitySelect, classrooms, 'id', (r) => `${r.code} — ${r.name}`);
      entitySelect.value = selectedClassroomId;
      entitySelect.addEventListener('change', () => { selectedClassroomId = entitySelect.value; loadView(); });
    }

    const viewSwitch = el(
      'div',
      { className: 'tabs' },
      el('button', { type: 'button', className: `tab-btn ${displayStyle === 'grid' ? 'is-active' : ''}`, onClick: () => { displayStyle = 'grid'; render(); } }, 'Grille hebdomadaire'),
      el('button', { type: 'button', className: `tab-btn ${displayStyle === 'list' ? 'is-active' : ''}`, onClick: () => { displayStyle = 'list'; render(); } }, 'Liste'),
    );

    container.appendChild(
      el(
        'div',
        { className: 'toolbar' },
        el('div', { className: 'toolbar-group' }, entitySelect, mode === 'teacher' && currentData?.total_weekly_hours !== undefined ? statusBadge(`${currentData.total_weekly_hours}h / semaine`, 'info') : null),
        viewSwitch,
      ),
    );

    // Allocations d'heures pour le mode classe
    if (mode === 'class' && currentData?.allocations?.length) {
      container.appendChild(
        el(
          'div',
          { style: 'display:flex;flex-wrap:wrap;gap:8px;' },
          currentData.allocations.map((al) => {
            const done = al.scheduled_hours >= al.target_hours;
            return statusBadge(`${al.subject_code} : ${al.scheduled_hours}h / ${al.target_hours}h`, done ? 'success' : 'warning');
          }),
        ),
      );
    }

    const slots = currentData?.slots || [];
    if (!slots.length) {
      container.appendChild(
        el(
          'div',
          { className: 'card' },
          emptyState({
            title: 'Aucun créneau planifié',
            description: mode === 'class' ? 'Ajoutez un créneau horaire ou vérifiez que des matières sont affectées à cette classe.' : 'Aucun cours planifié pour cette sélection.',
            actionLabel: canManage && mode === 'class' && !isClosed && currentData?.curriculum?.length ? 'Ajouter un créneau' : null,
            onAction: () => openSlotModal(null, currentData?.curriculum || [], classrooms, loadView),
          }),
        ),
      );
      return;
    }

    if (displayStyle === 'grid') {
      renderWeeklyGrid(slots, isClosed);
    } else {
      renderSlotsList(slots, isClosed);
    }
  }

  function renderWeeklyGrid(slots, isClosed) {
    const totalHeight = (END_HOUR - START_HOUR) * PX_PER_HOUR;
    const grid = el('div', { className: 'tt-grid' });

    grid.appendChild(el('div', { className: 'tt-head-cell' }, 'Heure'));
    for (const d of DAYS) grid.appendChild(el('div', { className: 'tt-head-cell' }, d.label));

    const hoursCol = el('div', { className: 'tt-hours-col', style: `height:${totalHeight}px;` });
    for (let h = START_HOUR; h < END_HOUR; h++) {
      hoursCol.appendChild(
        el('div', { className: 'tt-hour-label', style: `top:${(h - START_HOUR) * PX_PER_HOUR}px;height:${PX_PER_HOUR}px;` }, `${String(h).padStart(2, '0')}:00`),
      );
    }
    grid.appendChild(hoursCol);

    for (const d of DAYS) {
      const col = el('div', { className: 'tt-day-col', style: `height:${totalHeight}px;` });
      for (let h = START_HOUR; h < END_HOUR; h++) {
        col.appendChild(el('div', { className: 'tt-hour-line', style: `top:${(h - START_HOUR) * PX_PER_HOUR}px;` }));
      }
      const daySlots = slots.filter((s) => s.day_of_week === d.id);
      for (const s of daySlots) {
        const sMin = timeToMinutes(s.start_time) - START_HOUR * 60;
        const eMin = timeToMinutes(s.end_time) - START_HOUR * 60;
        const top = (sMin / 60) * PX_PER_HOUR;
        const height = Math.max(28, ((eMin - sMin) / 60) * PX_PER_HOUR - 2);
        const card = el(
          'div',
          {
            className: 'tt-slot',
            style: `top:${top}px;height:${height}px;`,
            title: `${s.subject_name} (${s.start_time}–${s.end_time})`,
            onClick: () => {
              if (canManage && mode === 'class' && !isClosed) {
                openSlotModal(s, currentData?.curriculum || [], classrooms, loadView);
              }
            },
          },
          el('div', { className: 'tt-slot-title' }, `${s.subject_code} • ${s.subject_name}`),
          el('div', { className: 'tt-slot-meta mono' }, `${s.start_time}–${s.end_time}${s.classroom_code ? ` • ${s.classroom_code}` : ''}`),
          height > 44 ? el('div', { className: 'tt-slot-meta' }, mode === 'class' ? (s.teacher_full_name || 'Sans prof') : s.class_name) : null,
        );
        col.appendChild(card);
      }
      grid.appendChild(col);
    }

    container.appendChild(el('div', { className: 'tt-grid-wrap' }, grid));
  }

  function renderSlotsList(slots, isClosed) {
    container.appendChild(
      el(
        'div',
        { className: 'card' },
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Jour'), el('th', {}, 'Horaire'), el('th', {}, 'Matière'), el('th', {}, 'Classe'), el('th', {}, 'Enseignant'), el('th', {}, 'Salle'), canManage && mode === 'class' && !isClosed ? el('th', { className: 'is-right' }, 'Actions') : null)),
            el(
              'tbody',
              {},
              slots.map((s) =>
                el(
                  'tr',
                  {},
                  el('td', { style: 'font-weight:600;' }, s.day_label),
                  el('td', { className: 'mono' }, `${s.start_time} – ${s.end_time}`),
                  el('td', {}, `${s.subject_name} (${s.slot_type_label})`),
                  el('td', {}, s.class_name),
                  el('td', { className: 'muted' }, s.teacher_full_name || '—'),
                  el('td', { className: 'muted' }, s.classroom_name || '—'),
                  canManage && mode === 'class' && !isClosed
                    ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                        el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', onClick: () => openSlotModal(s, currentData?.curriculum || [], classrooms, loadView) }, icon('edit', 14)),
                        el('button', {
                          type: 'button',
                          className: 'btn btn-danger-ghost btn-icon btn-sm',
                          onClick: async () => {
                            const ok = await confirmAction({ title: 'Supprimer le créneau', message: `Supprimer ${s.subject_name} (${s.day_label} ${s.start_time}) ?`, confirmLabel: 'Supprimer', danger: true });
                            if (!ok) return;
                            await apiFetch(`/api/timetables/slots/${s.id}`, { method: 'DELETE' });
                            showToast('Créneau supprimé.', 'success');
                            loadView();
                          },
                        }, icon('trash', 14)),
                      ))
                    : null,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  await loadMeta();
  await loadView();
}

function openSlotModal(existing, curriculum, classrooms, onSaved) {
  if (!curriculum.length) {
    showToast('Affectez d’abord au moins une matière dans Matières & Programmes.', 'error');
    return;
  }
  const csSel = el('select', { className: 'select' });
  selectOptions(csSel, curriculum, 'id', (c) => `${c.subject_name} (${c.teacher_full_name || 'Sans enseignant'})`);
  if (existing) csSel.value = String(existing.class_subject_id);

  const daySel = el('select', { className: 'select' }, DAYS.map((d) => el('option', { value: String(d.id) }, d.label)));
  daySel.value = String(existing?.day_of_week || 1);

  const typeSel = el('select', { className: 'select' },
    el('option', { value: 'COURSE' }, 'Cours'),
    el('option', { value: 'TD' }, 'Travaux dirigés'),
    el('option', { value: 'TP' }, 'Travaux pratiques'),
    el('option', { value: 'EXAM' }, 'Devoir surveillé'),
  );
  typeSel.value = existing?.slot_type || 'COURSE';

  const roomSel = el('select', { className: 'select' });
  selectOptions(roomSel, classrooms.filter((r) => r.is_active || r.id === existing?.classroom_id), 'id', (r) => `${r.code} — ${r.name}`, 'Salle non précisée');
  if (existing?.classroom_id) roomSel.value = String(existing.classroom_id);

  const startInp = el('input', { type: 'time', className: 'input', value: existing?.start_time || '08:00' });
  const endInp = el('input', { type: 'time', className: 'input', value: existing?.end_time || '10:00' });
  const notesInp = el('input', { className: 'input', value: existing?.notes || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;white-space:pre-line;' });

  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Planifier');
  const footer = [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler')];
  if (existing) {
    footer.push(
      el('button', {
        type: 'button',
        className: 'btn btn-danger-ghost',
        onClick: async () => {
          await apiFetch(`/api/timetables/slots/${existing.id}`, { method: 'DELETE' });
          showToast('Créneau supprimé.', 'success');
          modal.close();
          onSaved();
        },
      }, 'Supprimer'),
    );
  }
  footer.push(saveBtn);

  const modal = openModal({
    title: existing ? 'Modifier le créneau' : 'Nouveau créneau horaire',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Matière de la classe', csSel, true),
      formField('Jour', daySel),
      formField('Type de séance', typeSel),
      formField('Heure de début (07:00–20:00)', startInp),
      formField('Heure de fin', endInp),
      formField('Salle', roomSel, true),
      formField('Notes', notesInp, true),
    ),
    footer,
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        class_subject_id: Number(csSel.value),
        day_of_week: Number(daySel.value),
        slot_type: typeSel.value,
        classroom_id: roomSel.value ? Number(roomSel.value) : null,
        start_time: startInp.value,
        end_time: endInp.value,
        notes: notesInp.value,
      };
      if (existing) await apiFetch(`/api/timetables/slots/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/timetables/slots', { method: 'POST', body: payload });
      showToast('Créneau enregistré.', 'success');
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

function openCopyTimetableModal(targetClassId, classes, onSaved) {
  const others = classes.filter((c) => c.id !== targetClassId);
  const srcSel = el('select', { className: 'select' });
  selectOptions(srcSel, others, 'id', (c) => `${c.name} (${c.academic_year_name})`);
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const runBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Copier les créneaux');

  const modal = openModal({
    title: 'Copier un emploi du temps',
    body: el('div', { className: 'form-grid' }, el('div', { className: 'form-field is-full' }, errBox), formField('Classe source', srcSel, true)),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), runBtn],
  });

  runBtn.addEventListener('click', async () => {
    if (!srcSel.value) return;
    runBtn.disabled = true;
    try {
      const res = await apiFetch(`/api/timetables/class/${targetClassId}/copy`, { method: 'POST', body: { source_class_id: Number(srcSel.value) } });
      showToast(`${res.copied_count} créneau(x) copié(s), ${res.skipped_conflicts} conflit(s) ignoré(s).`, 'success');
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
