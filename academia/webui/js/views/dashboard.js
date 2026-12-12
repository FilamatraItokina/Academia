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

const ATTENDANCE_STATUS = {
  PRESENT: { label: 'Présent', variant: 'success' },
  ABSENT: { label: 'Absent', variant: 'danger' },
  LATE: { label: 'Retard', variant: 'warning' },
  EXCUSED: { label: 'Excusé', variant: 'info' },
};

const EVENT_CATEGORIES = [
  { code: 'ACADEMIC', label: 'Pédagogie' },
  { code: 'EXAM', label: 'Examen' },
  { code: 'MEETING', label: 'Réunion' },
  { code: 'HOLIDAY', label: 'Vacances / Férié' },
  { code: 'SPORTS', label: 'Sport & Culture' },
  { code: 'OTHER', label: 'Autre' },
];

const EVENT_AUDIENCES = [
  { code: 'ALL', label: "Tout l'établissement" },
  { code: 'STAFF', label: 'Administration & Direction' },
  { code: 'TEACHERS', label: 'Corps enseignant' },
  { code: 'STUDENTS_PARENTS', label: 'Élèves & Parents' },
];

export async function renderDashboard(container, { actor }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  let state = {
    date: todayIso,
    classId: '',
    status: 'ALL',
    includePast: false,
  };

  const canReadAtt = hasPerm(actor, 'attendance:read');
  const canWriteAtt = hasPerm(actor, 'attendance:write');
  const canWriteEvents = hasPerm(actor, 'announcements:write');

  async function loadAndRender() {
    const qs = new URLSearchParams({
      date: state.date,
      include_past: String(state.includePast),
    });
    if (state.classId) qs.set('class_id', state.classId);
    if (state.status && state.status !== 'ALL') qs.set('status', state.status);

    const data = await apiFetch(`/api/dashboard?${qs.toString()}`);
    renderContent(data);
  }

  function renderContent(data) {
    clearNode(container);
    const { overview, daily_attendance: daily, attendance_analytics: analytics, events, classes } = data;
    const kpis = overview.kpis || {};
    const activeYear = overview.active_year;
    const currentTerm = overview.current_term;

    const headerActions = [];
    if (canWriteAtt && classes.length) {
      headerActions.push(
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            onClick: () => openRollModal(classes, state.classId || classes[0]?.id, state.date, loadAndRender),
          },
          icon('check', 15),
          'Faire l’appel',
        ),
      );
    }
    if (canWriteEvents) {
      headerActions.push(
        el(
          'button',
          {
            type: 'button',
            className: 'btn',
            onClick: () => openEventModal(null, loadAndRender),
          },
          icon('plus', 15),
          'Nouvel événement',
        ),
      );
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Tableau de bord'),
          el(
            'p',
            { className: 'page-subtitle' },
            activeYear
              ? `Année active : ${activeYear.name}${currentTerm ? ` • ${currentTerm.name}` : ''}`
              : 'Aucune année scolaire active',
          ),
        ),
        el('div', { className: 'page-actions' }, headerActions),
      ),
    );

    const makeKpiCard = (label, value, meta, iconName, colorClass) =>
      el(
        'div',
        { className: 'kpi-card' },
        el(
          'div',
          { className: 'kpi-content' },
          el('span', { className: 'kpi-label' }, label),
          el('span', { className: 'kpi-value' }, value),
          el('span', { className: 'kpi-meta' }, meta),
        ),
        el('div', { className: `kpi-icon ${colorClass}`, 'aria-hidden': 'true' }, icon(iconName, 20)),
      );

    const kpiCards = [
      makeKpiCard('Élèves actifs', String(kpis.students_count ?? 0), `${kpis.enrolled_count ?? 0} inscrit(s) cette année`, 'students', 'is-indigo'),
      makeKpiCard('Enseignants', String(kpis.teachers_count ?? 0), 'Corps professoral actif', 'teachers', 'is-info'),
      makeKpiCard('Classes ouvertes', String(kpis.classes_count ?? 0), `${kpis.subjects_count ?? 0} matière(s) actives`, 'classes', 'is-warning'),
    ];

    if (daily && daily.stats) {
      kpiCards.push(
        makeKpiCard(
          'Assiduité du jour',
          `${daily.stats.attendance_rate}%`,
          `${daily.stats.absent_count} absent(s) · ${daily.stats.late_count} retard(s)`,
          'check',
          'is-success',
        ),
      );
    }
    container.appendChild(el('div', { className: 'kpi-grid' }, kpiCards));

    // Grille 2 colonnes : Vie scolaire (gauche) + Événements & Analytics (droite)
    const leftCard = buildAttendanceCard(daily, classes);
    const rightCol = el('div', { style: 'display:flex;flex-direction:column;gap:16px;' }, buildEventsCard(events), buildAnalyticsCard(analytics));

    container.appendChild(el('div', { className: 'split-2' }, leftCard, rightCol));
  }

  function buildAttendanceCard(daily, classes) {
    if (!canReadAtt) {
      return el('div', { className: 'card' }, el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Vie scolaire')), el('div', { className: 'card-body muted' }, 'Consultation de l’assiduité restreinte à votre rôle.'));
    }

    const dateInput = el('input', { type: 'date', className: 'input input-sm', value: state.date });
    dateInput.addEventListener('change', () => {
      state.date = dateInput.value || todayIso;
      loadAndRender();
    });

    const classSelect = el('select', { className: 'select input-sm' });
    selectOptions(classSelect, classes, 'id', (c) => c.name, 'Toutes les classes');
    classSelect.value = state.classId;
    classSelect.addEventListener('change', () => {
      state.classId = classSelect.value;
      loadAndRender();
    });

    const statusSelect = el('select', { className: 'select input-sm' },
      el('option', { value: 'ALL' }, 'Tous statuts'),
      el('option', { value: 'ABSENT' }, 'Absents'),
      el('option', { value: 'LATE' }, 'Retards'),
      el('option', { value: 'EXCUSED' }, 'Excusés'),
      el('option', { value: 'PRESENT' }, 'Présents'),
    );
    statusSelect.value = state.status;
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value;
      loadAndRender();
    });

    const records = daily?.records || [];
    let bodyNode;
    if (!records.length) {
      bodyNode = emptyState({
        title: 'Aucun relevé pour cette sélection',
        description: 'Sélectionnez une classe et enregistrez l’appel du jour pour suivre les présences et absences.',
        actionLabel: canWriteAtt && classes.length ? 'Faire l’appel' : null,
        onAction: canWriteAtt && classes.length ? () => openRollModal(classes, state.classId || classes[0].id, state.date, loadAndRender) : null,
      });
    } else {
      bodyNode = el(
        'div',
        { className: 'table-wrap' },
        el(
          'table',
          { className: 'table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Élève'), el('th', {}, 'Classe'), el('th', {}, 'Statut'), el('th', {}, 'Motif'), canWriteAtt ? el('th', { className: 'is-right' }, 'Actions') : null)),
          el(
            'tbody',
            {},
            records.slice(0, 40).map((r) => {
              const st = ATTENDANCE_STATUS[r.status] || { label: r.status, variant: 'neutral' };
              return el(
                'tr',
                {},
                el('td', {}, el('div', { style: 'font-weight:500;' }, r.student_full_name), el('div', { className: 'mono muted', style: 'font-size:11.5px;' }, r.matricule)),
                el('td', {}, r.class_name),
                el('td', {}, statusBadge(st.label + (r.status === 'ABSENT' && r.is_justified ? ' (Just.)' : ''), st.variant)),
                el('td', { className: 'muted' }, r.reason || '—'),
                canWriteAtt
                  ? el(
                      'td',
                      { className: 'is-right' },
                      el(
                        'div',
                        { className: 'row-actions' },
                        el(
                          'button',
                          {
                            type: 'button',
                            className: 'btn btn-ghost btn-icon btn-sm',
                            title: 'Modifier / Justifier',
                            onClick: () => openEditAttendanceModal(r, loadAndRender),
                          },
                          icon('edit', 14),
                        ),
                        el(
                          'button',
                          {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer',
                            onClick: async () => {
                              const ok = await confirmAction({
                                title: 'Supprimer le relevé de présence',
                                message: `Supprimer l’enregistrement de ${r.student_full_name} pour le ${r.attendance_date} ?`,
                                confirmLabel: 'Supprimer',
                                danger: true,
                              });
                              if (!ok) return;
                              await apiFetch(`/api/attendance/${r.id}`, { method: 'DELETE' });
                              showToast('Enregistrement supprimé.', 'success');
                              loadAndRender();
                            },
                          },
                          icon('trash', 14),
                        ),
                      ),
                    )
                  : null,
              );
            }),
          ),
        ),
      );
    }

    return el(
      'div',
      { className: 'card' },
      el(
        'div',
        { className: 'card-header' },
        el('h3', { className: 'card-title' }, 'Appels & Assiduité du jour'),
        el('div', { className: 'toolbar-group' }, dateInput, classSelect, statusSelect),
      ),
      bodyNode,
    );
  }

  function buildEventsCard(events) {
    const pastToggle = el('label', { className: 'checkbox-row', style: 'font-size:12px;' },
      el('input', {
        type: 'checkbox',
        checked: state.includePast,
        onChange: (e) => {
          state.includePast = e.target.checked;
          loadAndRender();
        },
      }),
      'Inclure passés',
    );

    const body = !events.length
      ? emptyState({ title: 'Aucun événement à venir', description: 'Les examens, réunions et jours fériés planifiés apparaîtront ici.' })
      : el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Événement'), el('th', {}, 'Type'), canWriteEvents ? el('th', { className: 'is-right' }, 'Actions') : null)),
            el(
              'tbody',
              {},
              events.map((ev) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono', style: 'white-space:nowrap;' }, ev.start_date + (ev.start_time ? ` ${ev.start_time}` : '')),
                  el('td', {}, el('div', { style: 'font-weight:500;' }, ev.title), el('div', { className: 'muted', style: 'font-size:11.5px;' }, ev.location ? `${ev.location} • ${ev.audience_label}` : ev.audience_label)),
                  el('td', {}, statusBadge(ev.category_label, ev.is_urgent ? 'warning' : 'neutral')),
                  canWriteEvents
                    ? el(
                        'td',
                        { className: 'is-right' },
                        el(
                          'div',
                          { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openEventModal(ev, loadAndRender) }, icon('edit', 14)),
                          el(
                            'button',
                            {
                              type: 'button',
                              className: 'btn btn-danger-ghost btn-icon btn-sm',
                              title: 'Supprimer',
                              onClick: async () => {
                                const ok = await confirmAction({
                                  title: 'Supprimer l’événement',
                                  message: `Supprimer « ${ev.title} » ?`,
                                  confirmLabel: 'Supprimer',
                                  danger: true,
                                });
                                if (!ok) return;
                                await apiFetch(`/api/events/${ev.id}`, { method: 'DELETE' });
                                showToast('Événement supprimé.', 'success');
                                loadAndRender();
                              },
                            },
                            icon('trash', 14),
                          ),
                        ),
                      )
                    : null,
                ),
              ),
            ),
          ),
        );

    return el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Agenda & Communications'), pastToggle),
      body,
    );
  }

  function buildAnalyticsCard(analytics) {
    if (!canReadAtt || !analytics || !analytics.length) {
      return null;
    }
    return el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Taux de présence par classe (7 derniers jours)')),
      el(
        'div',
        { className: 'card-body', style: 'display:flex;flex-direction:column;gap:10px;' },
        analytics.map((row) =>
          el(
            'div',
            { className: 'progress-row' },
            el(
              'div',
              { className: 'progress-head' },
              el('span', { style: 'font-weight:500;' }, row.class_name),
              el('span', { className: 'mono muted' }, `${row.attendance_rate}% (${row.records_count} relevés)`),
            ),
            el(
              'div',
              { className: 'progress-track' },
              el('div', {
                className: `progress-fill ${row.attendance_rate >= 95 ? 'is-success' : row.attendance_rate < 85 ? 'is-warning' : ''}`,
                style: `width:${Math.min(100, Math.max(0, row.attendance_rate))}%`,
              }),
            ),
          ),
        ),
      ),
    );
  }

  await loadAndRender();
}

async function openRollModal(classes, initialClassId, initialDate, onSaved) {
  let currentClassId = Number(initialClassId || classes[0]?.id);
  let currentDate = initialDate;
  let rollEntries = [];

  const classSelect = el('select', { className: 'select' });
  selectOptions(classSelect, classes, 'id', (c) => `${c.name} (${c.enrolled_count || 0} élèves)`);
  classSelect.value = String(currentClassId);

  const dateInput = el('input', { type: 'date', className: 'input', value: currentDate });
  const listWrap = el('div', { className: 'table-wrap' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });

  async function refreshRoll() {
    errBox.style.display = 'none';
    clearNode(listWrap);
    const data = await apiFetch(`/api/attendance/roll?class_id=${currentClassId}&date=${encodeURIComponent(currentDate)}`);
    rollEntries = data.entries || [];
    if (!rollEntries.length) {
      listWrap.appendChild(emptyState({ title: 'Aucun élève inscrit dans cette classe' }));
      return;
    }
    listWrap.appendChild(
      el(
        'table',
        { className: 'table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Élève'), el('th', {}, 'Statut'), el('th', {}, 'Motif / Remarque'), el('th', {}, 'Justifié'))),
        el(
          'tbody',
          {},
          rollEntries.map((entry) => {
            const stSel = el('select', { className: 'select input-sm' },
              el('option', { value: 'PRESENT' }, 'Présent'),
              el('option', { value: 'ABSENT' }, 'Absent'),
              el('option', { value: 'LATE' }, 'Retard'),
              el('option', { value: 'EXCUSED' }, 'Excusé'),
            );
            stSel.value = entry.status;
            stSel.addEventListener('change', () => { entry.status = stSel.value; });

            const reasonInp = el('input', { className: 'input input-sm', value: entry.reason || '', placeholder: 'Motif optionnel' });
            reasonInp.addEventListener('input', () => { entry.reason = reasonInp.value; });

            const justChk = el('input', { type: 'checkbox', checked: entry.is_justified });
            justChk.addEventListener('change', () => { entry.is_justified = justChk.checked; });

            return el('tr', {}, el('td', {}, `${entry.last_name} ${entry.first_name}`), el('td', {}, stSel), el('td', {}, reasonInp), el('td', {}, justChk));
          }),
        ),
      ),
    );
  }

  classSelect.addEventListener('change', () => { currentClassId = Number(classSelect.value); refreshRoll(); });
  dateInput.addEventListener('change', () => { currentDate = dateInput.value; refreshRoll(); });

  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Enregistrer l’appel');
  const modal = openModal({
    title: 'Feuille d’appel par classe',
    large: true,
    body: el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:12px;' },
      errBox,
      el('div', { className: 'form-grid' }, formField('Classe', classSelect), formField('Date de l’appel', dateInput)),
      listWrap,
    ),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Fermer'),
      saveBtn,
    ],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const res = await apiFetch('/api/attendance/roll', {
        method: 'POST',
        body: {
          class_id: currentClassId,
          attendance_date: currentDate,
          records: rollEntries.map((e) => ({
            student_id: e.student_id,
            status: e.status,
            reason: e.reason || '',
            is_justified: Boolean(e.is_justified),
          })),
        },
      });
      showToast(`Appel enregistré (${res.saved_count} élève(s)).`, 'success');
      modal.close();
      onSaved();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      saveBtn.disabled = false;
    }
  });

  await refreshRoll();
}

function openEditAttendanceModal(record, onSaved) {
  const statusSel = el('select', { className: 'select' },
    el('option', { value: 'PRESENT' }, 'Présent'),
    el('option', { value: 'ABSENT' }, 'Absent'),
    el('option', { value: 'LATE' }, 'Retard'),
    el('option', { value: 'EXCUSED' }, 'Excusé'),
  );
  statusSel.value = record.status;
  const reasonInp = el('input', { className: 'input', value: record.reason || '' });
  const justChk = el('input', { type: 'checkbox', checked: record.is_justified });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Mettre à jour');

  const modal = openModal({
    title: `Modifier l’assiduité — ${record.student_full_name}`,
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Statut', statusSel),
      formField('Motif / Justificatif', reasonInp),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, justChk, 'Absence ou retard justifié')),
    ),
    footer: [
      el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'),
      saveBtn,
    ],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      await apiFetch(`/api/attendance/${record.id}`, {
        method: 'PUT',
        body: { status: statusSel.value, reason: reasonInp.value, is_justified: justChk.checked },
      });
      showToast('Assiduité mise à jour.', 'success');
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

function openEventModal(existing, onSaved) {
  const titleInp = el('input', { className: 'input', value: existing?.title || '', placeholder: 'Conseil de classe / Examen blanc' });
  const catSel = el('select', { className: 'select' }, EVENT_CATEGORIES.map((c) => el('option', { value: c.code }, c.label)));
  catSel.value = existing?.category || 'ACADEMIC';
  const audSel = el('select', { className: 'select' }, EVENT_AUDIENCES.map((a) => el('option', { value: a.code }, a.label)));
  audSel.value = existing?.target_audience || 'ALL';
  const startDate = el('input', { type: 'date', className: 'input', value: existing?.start_date || new Date().toISOString().slice(0, 10) });
  const endDate = el('input', { type: 'date', className: 'input', value: existing?.end_date || '' });
  const startTime = el('input', { className: 'input', value: existing?.start_time || '', placeholder: '09:00' });
  const locationInp = el('input', { className: 'input', value: existing?.location || '', placeholder: 'Salle polyvalente' });
  const descInp = el('textarea', { className: 'textarea', value: existing?.description || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? 'Modifier l’événement' : 'Nouvel événement scolaire',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Titre', titleInp, true),
      formField('Catégorie', catSel),
      formField('Public cible', audSel),
      formField('Date de début', startDate),
      formField('Date de fin (optionnel)', endDate),
      formField('Heure (optionnel)', startTime),
      formField('Lieu', locationInp),
      formField('Description', descInp, true),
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
      const payload = {
        title: titleInp.value,
        category: catSel.value,
        target_audience: audSel.value,
        start_date: startDate.value,
        end_date: endDate.value || null,
        start_time: startTime.value,
        location: locationInp.value,
        description: descInp.value,
      };
      if (existing) {
        await apiFetch(`/api/events/${existing.id}`, { method: 'PUT', body: payload });
        showToast('Événement mis à jour.', 'success');
      } else {
        await apiFetch('/api/events', { method: 'POST', body: payload });
        showToast('Événement créé.', 'success');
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
