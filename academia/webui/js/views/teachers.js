import { apiFetch } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  emptyState,
  formField,
  icon,
  openModal,
  showToast,
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderTeachers(container, { actor, context, navigate }) {
  const canWrite = hasPerm(actor, 'teachers:write');
  let search = context?.search || '';
  let activeOnly = false;

  async function load() {
    const qs = new URLSearchParams({ search, active_only: String(activeOnly) });
    const teachers = await apiFetch(`/api/teachers?${qs.toString()}`);
    render(teachers);
  }

  function render(teachers) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Corps enseignant'),
          el('p', { className: 'page-subtitle' }, `${teachers.length} enseignant(s) enregistré(s) et leurs affectations pédagogiques.`),
        ),
        canWrite
          ? el('div', { className: 'page-actions' }, el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openTeacherModal(null, load) }, icon('plus', 15), 'Nouvel enseignant'))
          : null,
      ),
    );

    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:240px;', value: search, placeholder: 'Nom, code, spécialité, e-mail…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { search = searchInp.value; load(); } });

    const activeChk = el('label', { className: 'checkbox-row', style: 'font-size:12px;' },
      el('input', { type: 'checkbox', checked: activeOnly, onChange: (e) => { activeOnly = e.target.checked; load(); } }),
      'Actifs uniquement',
    );

    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('div', { className: 'toolbar-group' }, searchInp, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { search = searchInp.value; load(); } }, 'Filtrer'), activeChk)),
    );

    if (!teachers.length) {
      card.appendChild(emptyState({
        title: 'Aucun enseignant trouvé',
        actionLabel: canWrite ? 'Ajouter un enseignant' : null,
        onAction: canWrite ? () => openTeacherModal(null, load) : null,
      }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Code'), el('th', {}, 'Enseignant'), el('th', {}, 'Spécialité'), el('th', {}, 'Affectations'), el('th', {}, 'Contrat'), el('th', {}, 'État'), el('th', { className: 'is-right' }, 'Actions'))),
            el(
              'tbody',
              {},
              teachers.map((t) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono' }, t.employee_code),
                  el('td', {}, el('div', { style: 'font-weight:600;' }, `${t.last_name} ${t.first_name}`), el('div', { className: 'muted', style: 'font-size:11.5px;' }, `${t.email}${t.phone ? ` • ${t.phone}` : ''}`)),
                  el('td', {}, t.specialty),
                  el('td', { className: 'muted', style: 'max-width:240px;' }, t.assignments_preview || 'Aucune classe assignée'),
                  el('td', {}, t.contract_type),
                  el('td', {}, t.is_active ? statusBadge('Actif', 'success') : statusBadge('Inactif', 'neutral')),
                  el(
                    'td',
                    { className: 'is-right' },
                    el(
                      'div',
                      { className: 'row-actions' },
                      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => navigate('timetable', { mode: 'teacher', teacherId: t.id }) }, icon('clock', 13), 'Planning'),
                      canWrite ? el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openTeacherModal(t, load) }, icon('edit', 14)) : null,
                      canWrite
                        ? el('button', {
                            type: 'button',
                            className: 'btn btn-danger-ghost btn-icon btn-sm',
                            title: 'Supprimer',
                            onClick: async () => {
                              const ok = await confirmAction({ title: 'Supprimer l’enseignant', message: `Supprimer la fiche de ${t.last_name} ${t.first_name} ?`, confirmLabel: 'Supprimer', danger: true });
                              if (!ok) return;
                              await apiFetch(`/api/teachers/${t.id}`, { method: 'DELETE' });
                              showToast('Enseignant supprimé.', 'success');
                              load();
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

  await load();
}

function openTeacherModal(existing, onSaved) {
  const lastName = el('input', { className: 'input', value: existing?.last_name || '' });
  const firstName = el('input', { className: 'input', value: existing?.first_name || '' });
  const email = el('input', { type: 'email', className: 'input', value: existing?.email || '' });
  const phone = el('input', { className: 'input', value: existing?.phone || '' });
  const specialty = el('input', { className: 'input', value: existing?.specialty || '', placeholder: 'Mathématiques' });
  const qualif = el('input', { className: 'input', value: existing?.qualification || '', placeholder: 'CAPES / Agrégation' });
  const contract = el('select', { className: 'select' },
    el('option', { value: 'PERMANENT' }, 'Titulaire / CDI'),
    el('option', { value: 'CONTRACT' }, 'Contractuel'),
    el('option', { value: 'PART_TIME' }, 'Vacataire'),
  );
  contract.value = existing?.contract_type || 'PERMANENT';
  const hireDate = el('input', { type: 'date', className: 'input', value: existing?.hire_date || '' });
  const isActive = el('input', { type: 'checkbox', checked: existing ? existing.is_active : true });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier ${existing.last_name} ${existing.first_name}` : 'Nouvel enseignant',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Nom', lastName),
      formField('Prénom', firstName),
      formField('E-mail professionnel', email),
      formField('Téléphone', phone),
      formField('Spécialité', specialty),
      formField('Diplôme / Grade', qualif),
      formField('Contrat', contract),
      formField('Date d’embauche', hireDate),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, isActive, 'Enseignant actif')),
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
        email: email.value,
        phone: phone.value,
        specialty: specialty.value,
        qualification: qualif.value,
        contract_type: contract.value,
        hire_date: hireDate.value || null,
        is_active: isActive.checked,
      };
      if (existing) await apiFetch(`/api/teachers/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/teachers', { method: 'POST', body: payload });
      showToast('Fiche enseignant enregistrée.', 'success');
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
