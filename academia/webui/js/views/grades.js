import { apiFetch, saveExport } from '../api.js';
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

const ASSESSMENT_TYPES = [
  { code: 'TEST', label: 'Devoir' },
  { code: 'QUIZ', label: 'Interrogation' },
  { code: 'EXAM', label: 'Composition' },
  { code: 'HOMEWORK', label: 'Devoir maison' },
  { code: 'PRACTICAL', label: 'Travaux pratiques' },
];

export async function renderGrades(container, { actor }) {
  const canWrite = hasPerm(actor, 'grades:write');
  const isStudentOrParent = !canWrite && !hasPerm(actor, 'users:read') && !hasPerm(actor, 'classes:manage');

  if (isStudentOrParent) {
    await renderPersonalGrades(container);
    return;
  }

  let activeTab = 'assessments';
  let years = [];
  let classes = [];
  let selectedClassId = '';
  let selectedTermId = '';
  let curriculum = [];
  let assessments = [];
  let summary = null;
  let analytics = [];

  async function loadMeta() {
    [years, classes] = await Promise.all([
      apiFetch('/api/academic-years'),
      apiFetch('/api/classes?include_archived=false'),
    ]);
    if (!selectedClassId && classes.length) selectedClassId = String(classes[0].id);
    syncDefaultTerm();
  }

  function syncDefaultTerm() {
    const cls = classes.find((c) => String(c.id) === selectedClassId);
    const yr = years.find((y) => y.id === cls?.academic_year_id) || years.find((y) => y.status === 'ACTIVE') || years[0];
    const terms = yr?.terms || [];
    if (!terms.some((t) => String(t.id) === selectedTermId)) {
      const cur = terms.find((t) => t.is_current) || terms[0];
      selectedTermId = cur ? String(cur.id) : '';
    }
    return terms;
  }

  async function loadData() {
    const terms = syncDefaultTerm();
    if (!selectedClassId || !selectedTermId) {
      render(terms);
      return;
    }
    const qs = new URLSearchParams({ class_id: selectedClassId, term_id: selectedTermId });
    const [curRes, assessRes, summRes, anaRes] = await Promise.all([
      apiFetch(`/api/classes/${selectedClassId}/curriculum`),
      apiFetch(`/api/assessments?${qs.toString()}`),
      apiFetch(`/api/grades/summary?${qs.toString()}`),
      apiFetch(`/api/grades/analytics?term_id=${selectedTermId}`),
    ]);
    curriculum = curRes.items || [];
    assessments = assessRes || [];
    summary = summRes;
    analytics = anaRes || [];
    render(terms);
  }

  function render(terms) {
    clearNode(container);
    const tabs = el(
      'div',
      { className: 'tabs' },
      el('button', { type: 'button', className: `tab-btn ${activeTab === 'assessments' ? 'is-active' : ''}`, onClick: () => { activeTab = 'assessments'; render(terms); } }, `Évaluations (${assessments.length})`),
      el('button', { type: 'button', className: `tab-btn ${activeTab === 'summary' ? 'is-active' : ''}`, onClick: () => { activeTab = 'summary'; render(terms); } }, 'Synthèse & Classement'),
      el('button', { type: 'button', className: `tab-btn ${activeTab === 'analytics' ? 'is-active' : ''}`, onClick: () => { activeTab = 'analytics'; render(terms); } }, 'Statistiques'),
    );

    const actions = [tabs];
    if (selectedClassId && selectedTermId) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn',
          onClick: async () => {
            const cid = Number(selectedClassId);
            const tid = Number(selectedTermId);
            const r = await saveExport({
              bridgeCall: (b, tok) => b.save_grades_csv(tok, cid, tid),
              httpPath: `/api/grades/summary/csv?class_id=${cid}&term_id=${tid}`,
              fallbackFilename: `notes_classe_${cid}_periode_${tid}.csv`,
            });
            if (!r?.cancelled) showToast('Export CSV des moyennes généré.', 'success');
          },
        }, icon('download', 14), 'Export CSV'),
      );
    }
    if (canWrite && selectedClassId && selectedTermId && curriculum.length) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openAssessmentModal(null, { curriculum, termId: Number(selectedTermId) }, loadData),
        }, icon('plus', 15), 'Nouvelle évaluation'),
      );
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Évaluations & Notes'),
          el('p', { className: 'page-subtitle' }, 'Création des devoirs, saisie rapide des notes, moyennes pondérées sur 20 et classement.'),
        ),
        el('div', { className: 'page-actions' }, actions),
      ),
    );

    const classSel = el('select', { className: 'select input-sm' });
    selectOptions(classSel, classes, 'id', (c) => `${c.name} (${c.academic_year_name})`);
    classSel.value = selectedClassId;
    classSel.addEventListener('change', () => { selectedClassId = classSel.value; loadData(); });

    const termSel = el('select', { className: 'select input-sm' });
    selectOptions(termSel, terms, 'id', (t) => `${t.name}${t.is_current ? ' (Active)' : ''}`);
    termSel.value = selectedTermId;
    termSel.addEventListener('change', () => { selectedTermId = termSel.value; loadData(); });

    container.appendChild(el('div', { className: 'toolbar' }, el('div', { className: 'toolbar-group' }, classSel, termSel)));

    if (!selectedClassId || !selectedTermId) {
      container.appendChild(el('div', { className: 'card' }, emptyState({ title: 'Sélectionnez une classe et une période' })));
      return;
    }

    if (activeTab === 'assessments') renderAssessmentsTab();
    else if (activeTab === 'summary') renderSummaryTab();
    else renderAnalyticsTab();
  }

  function renderAssessmentsTab() {
    const card = el('div', { className: 'card' });
    if (!assessments.length) {
      card.appendChild(emptyState({
        title: 'Aucune évaluation pour cette période',
        description: 'Créez un devoir, une interrogation ou une composition pour saisir les notes.',
        actionLabel: canWrite && curriculum.length ? 'Créer une évaluation' : null,
        onAction: canWrite && curriculum.length ? () => openAssessmentModal(null, { curriculum, termId: Number(selectedTermId) }, loadData) : null,
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Intitulé'), el('th', {}, 'Matière'), el('th', {}, 'Type'), el('th', { className: 'is-right' }, 'Barème / Coeff.'), el('th', { className: 'is-right' }, 'Saisies'), el('th', {}, 'Publication'), el('th', { className: 'is-right' }, 'Actions'))),
            el(
              'tbody',
              {},
              assessments.map((a) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono' }, a.assessment_date),
                  el('td', { style: 'font-weight:600;' }, a.title),
                  el('td', {}, `${a.subject_name}`),
                  el('td', {}, a.type_label),
                  el('td', { className: 'is-right mono' }, `/${a.max_score} (x${a.weight})`),
                  el('td', { className: 'is-right mono' }, `${a.graded_count}/${a.students_count}`),
                  el('td', {}, a.is_published ? statusBadge('Publiée', 'success') : statusBadge('Masquée', 'neutral')),
                  el(
                    'td',
                    { className: 'is-right' },
                    el(
                      'div',
                      { className: 'row-actions' },
                      el('button', { type: 'button', className: 'btn btn-sm btn-primary', onClick: () => openGradeSheetModal(a.id, canWrite, loadData) }, canWrite ? 'Saisir notes' : 'Consulter'),
                      canWrite ? el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openAssessmentModal(a, { curriculum, termId: Number(selectedTermId) }, loadData) }, icon('edit', 14)) : null,
                      canWrite
                        ? el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer',
                            onClick: async () => {
                              const ok = await confirmAction({ title: 'Supprimer l’évaluation', message: `Supprimer « ${a.title} » et toutes ses notes ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              await apiFetch(`/api/assessments/${a.id}`, { method: 'DELETE' });
                              showToast('Évaluation supprimée.', 'success');
                              loadData();
                            },
                          }, icon('trash', 14))
                        : null,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }
    container.appendChild(card);
  }

  function renderSummaryTab() {
    if (!summary || !summary.rows.length) {
      container.appendChild(el('div', { className: 'card' }, emptyState({ title: 'Aucune donnée de moyenne disponible' })));
      return;
    }
    container.appendChild(
      el(
        'div',
        { className: 'card' },
        el(
          'div',
          { className: 'card-header' },
          el('h3', { className: 'card-title' }, `Moyennes trimestrielles — ${summary.class_info.name}`),
          el('span', { className: 'mono', style: 'font-weight:600;' }, `Moyenne classe : ${summary.class_general_average !== null ? `${summary.class_general_average.toFixed(2)}/20` : '—'}`),
        ),
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', {}, 'Rang'),
                el('th', {}, 'Élève'),
                summary.subjects.map((s) => el('th', { className: 'is-right', title: s.subject_name }, `${s.subject_code} (x${s.coefficient})`)),
                el('th', { className: 'is-right' }, 'Moy. Gén.'),
              ),
            ),
            el(
              'tbody',
              {},
              summary.rows.map((r) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono', style: 'font-weight:700;' }, r.rank ? `${r.rank}e` : '—'),
                  el('td', { style: 'font-weight:500;' }, r.full_name),
                  summary.subjects.map((s) => {
                    const v = r.subject_averages[s.class_subject_id];
                    return el('td', { className: 'is-right mono' }, v !== null && v !== undefined ? v.toFixed(2) : '—');
                  }),
                  el('td', { className: 'is-right mono', style: 'font-weight:700;' }, r.general_average !== null ? r.general_average.toFixed(2) : '—'),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  function renderAnalyticsTab() {
    container.appendChild(
      el(
        'div',
        { className: 'card' },
        el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Taux de réussite par classe (>= 10/20)')),
        !analytics.length
          ? emptyState({ title: 'Aucune statistique disponible' })
          : el(
              'div',
              { className: 'table-wrap' },
              el(
                'table',
                { className: 'table' },
                el('thead', {}, el('tr', {}, el('th', {}, 'Classe'), el('th', {}, 'Niveau'), el('th', { className: 'is-right' }, 'Évalués'), el('th', { className: 'is-right' }, 'Moyenne classe'), el('th', { className: 'is-right' }, 'Taux réussite'))),
                el(
                  'tbody',
                  {},
                  analytics.map((a) =>
                    el(
                      'tr',
                      {},
                      el('td', { style: 'font-weight:600;' }, a.class_name),
                      el('td', { className: 'muted' }, a.level_name),
                      el('td', { className: 'is-right mono' }, `${a.evaluated_count}/${a.students_count}`),
                      el('td', { className: 'is-right mono' }, a.class_average !== null ? `${a.class_average.toFixed(2)}/20` : '—'),
                      el('td', { className: 'is-right mono' }, `${a.pass_rate}%`),
                    ),
                  ),
                ),
              ),
            ),
      ),
    );
  }

  await loadMeta();
  await loadData();
}

async function renderPersonalGrades(container) {
  clearNode(container);
  const data = await apiFetch('/api/grades/my');
  const students = data.students || [];

  container.appendChild(
    el(
      'div',
      { className: 'page-header' },
      el('div', {}, el('h1', { className: 'page-title' }, 'Mes notes publiées'), el('p', { className: 'page-subtitle' }, 'Relevé chronologique des évaluations publiées.')),
    ),
  );

  if (!students.length) {
    container.appendChild(el('div', { className: 'card' }, emptyState({ title: 'Aucune note publiée pour votre compte' })));
    return;
  }

  for (const item of students) {
    const st = item.student;
    const grades = item.grades || [];
    container.appendChild(
      el(
        'div',
        { className: 'card' },
        el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, `${st.last_name} ${st.first_name} (${st.matricule})`)),
        !grades.length
          ? emptyState({ title: 'Aucune note publiée' })
          : el(
              'div',
              { className: 'table-wrap' },
              el(
                'table',
                { className: 'table' },
                el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Période'), el('th', {}, 'Matière'), el('th', {}, 'Évaluation'), el('th', { className: 'is-right' }, 'Note'), el('th', {}, 'Appréciation'))),
                el(
                  'tbody',
                  {},
                  grades.map((g) =>
                    el(
                      'tr',
                      {},
                      el('td', { className: 'mono' }, g.assessment_date),
                      el('td', {}, g.term_name),
                      el('td', { style: 'font-weight:600;' }, g.subject_name),
                      el('td', {}, g.title),
                      el('td', { className: 'is-right mono', style: 'font-weight:700;' }, g.is_absent ? statusBadge('Absent', 'warning') : `${g.score ?? '—'} / ${g.max_score}`),
                      el('td', { className: 'muted' }, g.comment || '—'),
                    ),
                  ),
                ),
              ),
            ),
      ),
    );
  }
}

function openAssessmentModal(existing, { curriculum, termId }, onSaved) {
  const csSel = el('select', { className: 'select', disabled: Boolean(existing) });
  selectOptions(csSel, curriculum, 'id', (c) => `${c.subject_name} (${c.teacher_full_name || 'Sans prof'})`);
  if (existing) csSel.value = String(existing.class_subject_id);

  const titleInp = el('input', { className: 'input', value: existing?.title || '', placeholder: 'Devoir surveillé n°1' });
  const typeSel = el('select', { className: 'select' }, ASSESSMENT_TYPES.map((t) => el('option', { value: t.code }, t.label)));
  typeSel.value = existing?.assessment_type || 'TEST';
  const dateInp = el('input', { type: 'date', className: 'input', value: existing?.assessment_date || new Date().toISOString().slice(0, 10) });
  const maxInp = el('input', { type: 'number', step: '0.5', min: '1', className: 'input', value: String(existing?.max_score || 20) });
  const weightInp = el('input', { type: 'number', step: '0.5', min: '0.5', className: 'input', value: String(existing?.weight || 1) });
  const pubChk = el('input', { type: 'checkbox', checked: existing ? existing.is_published : true });
  const descInp = el('textarea', { className: 'textarea', value: existing?.description || '' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier « ${existing.title} »` : 'Nouvelle évaluation',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Matière de la classe', csSel, true),
      formField('Intitulé', titleInp, true),
      formField('Type', typeSel),
      formField('Date', dateInp),
      formField('Barème (max)', maxInp),
      formField('Coefficient dans la matière', weightInp),
      formField('Description', descInp, true),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, pubChk, 'Publier les notes aux élèves et parents')),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        class_subject_id: Number(csSel.value),
        term_id: termId,
        title: titleInp.value,
        assessment_type: typeSel.value,
        assessment_date: dateInp.value,
        max_score: Number(maxInp.value),
        weight: Number(weightInp.value),
        description: descInp.value,
        is_published: pubChk.checked,
      };
      if (existing) await apiFetch(`/api/assessments/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/assessments', { method: 'POST', body: payload });
      showToast('Évaluation enregistrée.', 'success');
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

async function openGradeSheetModal(assessmentId, canWrite, onSaved) {
  const sheet = await apiFetch(`/api/assessments/${assessmentId}/sheet`);
  const assess = sheet.assessment;
  const entries = sheet.entries || [];
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });

  const tableBody = el(
    'tbody',
    {},
    entries.map((entry) => {
      const scoreInp = el('input', {
        type: 'number',
        step: '0.25',
        min: '0',
        max: String(assess.max_score),
        className: 'input input-sm mono',
        style: 'width:90px;text-align:right;',
        value: entry.score !== null && entry.score !== undefined ? String(entry.score) : '',
        disabled: !canWrite || entry.is_absent,
      });
      const absChk = el('input', { type: 'checkbox', checked: entry.is_absent, disabled: !canWrite });
      const comInp = el('input', { className: 'input input-sm', value: entry.comment || '', placeholder: 'Observation…', disabled: !canWrite });

      absChk.addEventListener('change', () => {
        entry.is_absent = absChk.checked;
        scoreInp.disabled = !canWrite || absChk.checked;
        if (absChk.checked) {
          scoreInp.value = '';
          entry.score = null;
        }
      });
      scoreInp.addEventListener('input', () => {
        entry.score = scoreInp.value.trim() === '' ? null : Number(scoreInp.value);
      });
      comInp.addEventListener('input', () => {
        entry.comment = comInp.value;
      });

      return el(
        'tr',
        {},
        el('td', { className: 'mono' }, entry.matricule),
        el('td', { style: 'font-weight:500;' }, entry.full_name),
        el('td', {}, scoreInp),
        el('td', {}, absChk),
        el('td', {}, comInp),
      );
    }),
  );

  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Enregistrer toutes les notes');
  const footer = [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Fermer')];
  if (canWrite) footer.push(saveBtn);

  const modal = openModal({
    title: `${assess.title} — ${assess.subject_name} (/${assess.max_score})`,
    large: true,
    body: el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:10px;' },
      el('div', { className: 'muted mono', style: 'font-size:12px;' }, `Classe : ${assess.class_name} • Moyenne actuelle : ${sheet.stats.average ?? '—'} • Saisies : ${sheet.stats.count_graded}/${sheet.stats.count_total}`),
      errBox,
      el('div', { className: 'table-wrap' }, el('table', { className: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Matricule'), el('th', {}, 'Élève'), el('th', {}, `Note /${assess.max_score}`), el('th', {}, 'Absent'), el('th', {}, 'Appréciation'))), tableBody)),
    ),
    footer,
  });

  if (canWrite) {
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      errBox.style.display = 'none';
      try {
        const res = await apiFetch(`/api/assessments/${assessmentId}/grades`, {
          method: 'POST',
          body: {
            entries: entries.map((e) => ({
              student_id: e.student_id,
              score: e.is_absent ? null : e.score,
              is_absent: Boolean(e.is_absent),
              comment: e.comment || '',
            })),
          },
        });
        showToast(`${res.saved_count} note(s) enregistrée(s).`, 'success');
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
}
