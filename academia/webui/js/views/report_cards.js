import { apiFetch, hasNativeBridge, saveExport } from '../api.js';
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

export async function renderReportCards(container, { actor }) {
  const canManage = hasPerm(actor, 'report_cards:manage');
  const canWriteRemarks = canManage || (actor.role_codes || []).includes('TEACHER');
  const isPersonalOnly = !canWriteRemarks && !hasPerm(actor, 'classes:manage') && !hasPerm(actor, 'users:read');

  if (isPersonalOnly) {
    await renderPersonalReportCards(container);
    return;
  }

  let years = [];
  let classes = [];
  let selectedClassId = '';
  let selectedTermId = '';
  let cards = [];

  async function loadMeta() {
    [years, classes] = await Promise.all([
      apiFetch('/api/academic-years'),
      apiFetch('/api/classes?include_archived=false'),
    ]);
    if (!selectedClassId && classes.length) selectedClassId = String(classes[0].id);
  }

  function syncTerms() {
    const cls = classes.find((c) => String(c.id) === selectedClassId);
    const yr = years.find((y) => y.id === cls?.academic_year_id) || years.find((y) => y.status === 'ACTIVE') || years[0];
    const terms = yr?.terms || [];
    if (!terms.some((t) => String(t.id) === selectedTermId)) {
      const cur = terms.find((t) => t.is_current) || terms[0];
      selectedTermId = cur ? String(cur.id) : '';
    }
    return terms;
  }

  async function loadCards() {
    const terms = syncTerms();
    if (selectedClassId && selectedTermId) {
      cards = await apiFetch(`/api/report-cards?class_id=${selectedClassId}&term_id=${selectedTermId}`);
    } else {
      cards = [];
    }
    render(terms);
  }

  function render(terms) {
    clearNode(container);
    const actions = [];
    if (canManage && selectedClassId && selectedTermId) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: async () => {
            const res = await apiFetch('/api/report-cards/generate', {
              method: 'POST',
              body: { class_id: Number(selectedClassId), term_id: Number(selectedTermId) },
            });
            showToast(`${res.generated_count} bulletin(s) généré(s) (${res.skipped_validated} déjà validé(s)).`, 'success');
            loadCards();
          },
        }, icon('plus', 15), 'Générer les bulletins'),
        el('button', {
          type: 'button',
          className: 'btn',
          onClick: async () => {
            const ok = await confirmAction({ title: 'Valider toute la classe', message: 'Valider tous les bulletins en brouillon de cette classe ?', confirmLabel: 'Tout valider' });
            if (!ok) return;
            const res = await apiFetch('/api/report-cards/validate-all', {
              method: 'POST',
              body: { class_id: Number(selectedClassId), term_id: Number(selectedTermId) },
            });
            showToast(`${res.validated_count} bulletin(s) validé(s).`, 'success');
            loadCards();
          },
        }, icon('check', 15), 'Tout valider'),
      );
    }

    if (cards.length && selectedClassId && selectedTermId) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn',
          onClick: async () => {
            const r = await saveExport({
              bridgeCall: hasNativeBridge()
                ? (b, tok) => b.save_report_cards_batch(tok, Number(selectedClassId), Number(selectedTermId), 'pdf')
                : null,
              httpPath: `/api/report-cards/export-batch?class_id=${selectedClassId}&term_id=${selectedTermId}&fmt=pdf`,
              fallbackFilename: `bulletins_classe_${selectedClassId}_periode_${selectedTermId}_pdf.zip`,
            });
            if (!r?.cancelled) showToast('Archive ZIP des bulletins PDF téléchargée.', 'success');
          },
        }, icon('download', 14), 'Lot PDF'),
        el('button', {
          type: 'button',
          className: 'btn',
          onClick: async () => {
            const r = await saveExport({
              bridgeCall: hasNativeBridge()
                ? (b, tok) => b.save_report_cards_batch(tok, Number(selectedClassId), Number(selectedTermId), 'docx')
                : null,
              httpPath: `/api/report-cards/export-batch?class_id=${selectedClassId}&term_id=${selectedTermId}&fmt=docx`,
              fallbackFilename: `bulletins_classe_${selectedClassId}_periode_${selectedTermId}_docx.zip`,
            });
            if (!r?.cancelled) showToast('Archive ZIP des bulletins Word téléchargée.', 'success');
          },
        }, icon('download', 14), 'Lot Word'),
      );
    }

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Bulletins scolaires (PDF & Word)'),
          el('p', { className: 'page-subtitle' }, 'Génération trimestrielle, appréciations par matière, mention du conseil, validation et export PDF / Word (.docx).'),
        ),
        el('div', { className: 'page-actions' }, actions),
      ),
    );

    const classSel = el('select', { className: 'select input-sm' });
    selectOptions(classSel, classes, 'id', (c) => `${c.name} (${c.academic_year_name})`);
    classSel.value = selectedClassId;
    classSel.addEventListener('change', () => { selectedClassId = classSel.value; loadCards(); });

    const termSel = el('select', { className: 'select input-sm' });
    selectOptions(termSel, terms, 'id', (t) => `${t.name}${t.is_current ? ' (Active)' : ''}`);
    termSel.value = selectedTermId;
    termSel.addEventListener('change', () => { selectedTermId = termSel.value; loadCards(); });

    container.appendChild(el('div', { className: 'toolbar' }, el('div', { className: 'toolbar-group' }, classSel, termSel)));

    const card = el('div', { className: 'card' });
    if (!cards.length) {
      card.appendChild(emptyState({
        title: 'Aucun bulletin généré pour cette classe et cette période',
        description: 'Cliquez sur « Générer les bulletins » pour calculer les moyennes, rangs et mentions à partir des notes saisies.',
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Rang'), el('th', {}, 'Élève'), el('th', { className: 'is-right' }, 'Moy. Gén.'), el('th', {}, 'Mention'), el('th', { className: 'is-right' }, 'Abs. / Ret.'), el('th', {}, 'Statut'), el('th', { className: 'is-right' }, 'Actions'))),
            el(
              'tbody',
              {},
              cards.map((rc) => {
                const fnameBase = `Bulletin_${rc.class_name}_${rc.matricule}_${rc.student_last_name}`.replace(/[^A-Za-z0-9._-]+/g, '_');
                return el(
                  'tr',
                  {},
                  el('td', { className: 'mono', style: 'font-weight:700;' }, rc.rank ? `${rc.rank}/${rc.total_students}` : '—'),
                  el('td', {}, el('div', { style: 'font-weight:600;' }, rc.student_full_name), el('div', { className: 'mono muted', style: 'font-size:11.5px;' }, rc.matricule)),
                  el('td', { className: 'is-right mono', style: 'font-weight:700;' }, rc.general_average !== null ? `${rc.general_average.toFixed(2)}/20` : '—'),
                  el('td', {}, rc.honor_mention || '—'),
                  el('td', { className: 'is-right mono muted' }, `${rc.absences_count} / ${rc.lates_count}`),
                  el('td', {}, rc.status === 'VALIDATED' ? statusBadge('Validé', 'success') : statusBadge('Brouillon', 'warning')),
                  el(
                    'td',
                    { className: 'is-right' },
                    el(
                      'div',
                      { className: 'row-actions' },
                      el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openReportCardDetailModal(rc.id, actor, canManage, canWriteRemarks, loadCards) }, 'Détails'),
                      el('button', {
                        type: 'button',
                        className: 'btn btn-sm',
                        onClick: async () => {
                          const r = await saveExport({
                            bridgeCall: (b, tok) => b.save_report_card(tok, rc.id, 'pdf', `${fnameBase}.pdf`),
                            httpPath: `/api/report-cards/${rc.id}/export?fmt=pdf`,
                            fallbackFilename: `${fnameBase}.pdf`,
                          });
                          if (!r?.cancelled) showToast('Bulletin PDF exporté.', 'success');
                        },
                      }, 'PDF'),
                      el('button', {
                        type: 'button',
                        className: 'btn btn-sm',
                        onClick: async () => {
                          const r = await saveExport({
                            bridgeCall: (b, tok) => b.save_report_card(tok, rc.id, 'docx', `${fnameBase}.docx`),
                            httpPath: `/api/report-cards/${rc.id}/export?fmt=docx`,
                            fallbackFilename: `${fnameBase}.docx`,
                          });
                          if (!r?.cancelled) showToast('Bulletin Word (.docx) exporté.', 'success');
                        },
                      }, 'Word'),
                      canManage && rc.status === 'DRAFT'
                        ? el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer le brouillon',
                            onClick: async () => {
                              const ok = await confirmAction({ title: 'Supprimer le brouillon', message: `Supprimer le bulletin en brouillon de ${rc.student_full_name} ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              await apiFetch(`/api/report-cards/${rc.id}`, { method: 'DELETE' });
                              showToast('Bulletin supprimé.', 'success');
                              loadCards();
                            },
                          }, icon('trash', 14))
                        : null,
                    ),
                  ),
                );
              }),
            ),
          ),
        ),
      );
    }
    container.appendChild(card);
  }

  await loadMeta();
  await loadCards();
}

async function renderPersonalReportCards(container) {
  clearNode(container);
  const cards = await apiFetch('/api/report-cards/my');
  container.appendChild(
    el('div', { className: 'page-header' }, el('div', {}, el('h1', { className: 'page-title' }, 'Mes bulletins validés'), el('p', { className: 'page-subtitle' }, 'Téléchargez vos bulletins officiels au format PDF ou Word (.docx).'))),
  );
  if (!cards.length) {
    container.appendChild(el('div', { className: 'card' }, emptyState({ title: 'Aucun bulletin validé disponible' })));
    return;
  }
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
          el('thead', {}, el('tr', {}, el('th', {}, 'Année / Période'), el('th', {}, 'Élève'), el('th', {}, 'Classe'), el('th', { className: 'is-right' }, 'Moyenne'), el('th', {}, 'Mention'), el('th', { className: 'is-right' }, 'Télécharger'))),
          el(
            'tbody',
            {},
            cards.map((rc) => {
              const fnameBase = `Bulletin_${rc.class_name}_${rc.matricule}`.replace(/[^A-Za-z0-9._-]+/g, '_');
              return el(
                'tr',
                {},
                el('td', {}, `${rc.academic_year_name} • ${rc.term_name}`),
                el('td', { style: 'font-weight:600;' }, rc.student_full_name),
                el('td', {}, rc.class_name),
                el('td', { className: 'is-right mono', style: 'font-weight:700;' }, rc.general_average !== null ? `${rc.general_average.toFixed(2)}/20` : '—'),
                el('td', {}, rc.honor_mention || '—'),
                el(
                  'td',
                  { className: 'is-right' },
                  el(
                    'div',
                    { className: 'row-actions' },
                    el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openReportCardDetailModal(rc.id, {}, false, false, () => {}) }, 'Aperçu'),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-sm btn-primary',
                      onClick: () => saveExport({ bridgeCall: (b, tok) => b.save_report_card(tok, rc.id, 'pdf', `${fnameBase}.pdf`), httpPath: `/api/report-cards/${rc.id}/export?fmt=pdf`, fallbackFilename: `${fnameBase}.pdf` }),
                    }, 'PDF'),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-sm',
                      onClick: () => saveExport({ bridgeCall: (b, tok) => b.save_report_card(tok, rc.id, 'docx', `${fnameBase}.docx`), httpPath: `/api/report-cards/${rc.id}/export?fmt=docx`, fallbackFilename: `${fnameBase}.docx` }),
                    }, 'Word'),
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    ),
  );
}

async function openReportCardDetailModal(rcId, actor, canManage, canWriteRemarks, onUpdated) {
  const detail = await apiFetch(`/api/report-cards/${rcId}`);
  const isDraft = detail.status === 'DRAFT' && detail.academic_year_status !== 'CLOSED';
  const editableRemarks = isDraft && canWriteRemarks;

  const honorInp = el('input', { className: 'input', value: detail.honor_mention || '', disabled: !(isDraft && canManage) });
  const councilInp = el('textarea', { className: 'textarea', value: detail.council_remark || '', disabled: !(isDraft && canManage) });
  const remarkMap = new Map();

  const subjectsTable = el(
    'table',
    { className: 'table' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Matière'), el('th', { className: 'is-right' }, 'Coeff.'), el('th', { className: 'is-right' }, 'Élève'), el('th', { className: 'is-right' }, 'Classe'), el('th', {}, 'Appréciation professeur'))),
    el(
      'tbody',
      {},
      detail.subjects.map((sub) => {
        const initialRemark = sub.teacher_remark || '';
        const inp = el('input', {
          className: 'input input-sm',
          value: initialRemark,
          placeholder: 'Appréciation…',
          disabled: !editableRemarks,
        });
        remarkMap.set(sub.class_subject_id, { inp, initialRemark });
        return el(
          'tr',
          {},
          el('td', {}, el('div', { style: 'font-weight:600;' }, sub.subject_name), el('div', { className: 'muted', style: 'font-size:11px;' }, sub.teacher_name || '—')),
          el('td', { className: 'is-right mono' }, String(sub.coefficient)),
          el('td', { className: 'is-right mono', style: 'font-weight:700;' }, sub.subject_average !== null ? sub.subject_average.toFixed(2) : '—'),
          el('td', { className: 'is-right mono muted' }, sub.class_subject_average !== null ? sub.class_subject_average.toFixed(2) : '—'),
          el('td', {}, inp),
        );
      }),
    ),
  );

  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const footer = [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Fermer')];

  if (editableRemarks) {
    footer.push(
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: async () => {
          errBox.style.display = 'none';
          try {
            const subject_remarks = Array.from(remarkMap.entries())
              .filter(([, item]) => canManage || item.inp.value.trim() !== item.initialRemark.trim())
              .map(([csId, item]) => ({
                class_subject_id: csId,
                teacher_remark: item.inp.value,
              }));
            const body = { subject_remarks };
            if (canManage) {
              body.honor_mention = honorInp.value;
              body.council_remark = councilInp.value;
            }
            await apiFetch(`/api/report-cards/${rcId}/remarks`, { method: 'POST', body });
            showToast('Appréciations enregistrées.', 'success');
            modal.close();
            onUpdated();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.style.display = 'block';
          }
        },
      }, 'Enregistrer appréciations'),
    );
  }
  if (canManage && detail.status === 'DRAFT') {
    footer.push(
      el('button', {
        type: 'button',
        className: 'btn',
        onClick: async () => {
          await apiFetch(`/api/report-cards/${rcId}/validate`, { method: 'POST', body: {} });
          showToast('Bulletin validé.', 'success');
          modal.close();
          onUpdated();
        },
      }, icon('check', 14), 'Valider'),
    );
  } else if (canManage && detail.status === 'VALIDATED' && detail.academic_year_status !== 'CLOSED') {
    footer.push(
      el('button', {
        type: 'button',
        className: 'btn',
        onClick: async () => {
          await apiFetch(`/api/report-cards/${rcId}/reopen`, { method: 'POST', body: {} });
          showToast('Bulletin réouvert en brouillon.', 'success');
          modal.close();
          onUpdated();
        },
      }, 'Réouvrir en brouillon'),
    );
  }

  const modal = openModal({
    title: `Bulletin — ${detail.student_full_name} (${detail.class_name} • ${detail.term_name})`,
    large: true,
    body: el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:12px;' },
      errBox,
      el(
        'div',
        { className: 'toolbar' },
        el('div', { className: 'mono', style: 'font-size:12.5px;' }, `Moyenne : ${detail.general_average !== null ? `${detail.general_average.toFixed(2)}/20` : '—'} • Classe : ${detail.class_average !== null ? `${detail.class_average.toFixed(2)}/20` : '—'} • Rang : ${detail.rank ? `${detail.rank}/${detail.total_students}` : '—'}`),
        detail.status === 'VALIDATED' ? statusBadge('Validé', 'success') : statusBadge('Brouillon', 'warning'),
      ),
      el('div', { className: 'table-wrap' }, subjectsTable),
      el('div', { className: 'form-grid' }, formField('Mention du conseil', honorInp), formField('Appréciation générale', councilInp, true)),
    ),
    footer,
  });
}
