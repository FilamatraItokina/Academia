import { apiFetch } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  emptyState,
  formField,
  formatDateTime,
  icon,
  openModal,
  selectOptions,
  showToast,
  statusBadge,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderUsers(container, { actor }) {
  const canWrite = hasPerm(actor, 'users:write');
  let search = '';
  let roleFilter = '';
  let roles = [];

  async function load() {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (roleFilter) qs.set('role_code', roleFilter);
    const [users, rolePayload] = await Promise.all([
      apiFetch(`/api/users?${qs.toString()}`),
      hasPerm(actor, 'roles:read') ? apiFetch('/api/roles') : Promise.resolve({ roles: [] }),
    ]);
    roles = rolePayload.roles || [];
    render(users);
  }

  function render(users) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el('div', {}, el('h1', { className: 'page-title' }, 'Comptes utilisateurs'), el('p', { className: 'page-subtitle' }, `${users.length} compte(s) locaux avec contrôle d’accès par rôles.`)),
        canWrite ? el('div', { className: 'page-actions' }, el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openUserModal(null, roles, load) }, icon('plus', 15), 'Nouvel utilisateur')) : null,
      ),
    );

    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:220px;', value: search, placeholder: 'Nom, prénom ou e-mail…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { search = searchInp.value; load(); } });

    const roleSel = el('select', { className: 'select input-sm' });
    selectOptions(roleSel, roles, 'code', (r) => r.name, 'Tous les rôles');
    roleSel.value = roleFilter;
    roleSel.addEventListener('change', () => { roleFilter = roleSel.value; load(); });

    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('div', { className: 'toolbar-group' }, searchInp, roleSel, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { search = searchInp.value; load(); } }, 'Filtrer'))),
      !users.length
        ? emptyState({ title: 'Aucun utilisateur trouvé' })
        : el(
            'div',
            { className: 'table-wrap' },
            el(
              'table',
              { className: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Utilisateur'), el('th', {}, 'Rôles'), el('th', {}, 'Dernière connexion'), el('th', {}, 'État'), canWrite ? el('th', { className: 'is-right' }, 'Actions') : null)),
              el(
                'tbody',
                {},
                users.map((u) =>
                  el(
                    'tr',
                    {},
                    el('td', {}, el('div', { style: 'font-weight:600;' }, `${u.last_name} ${u.first_name}`), el('div', { className: 'muted', style: 'font-size:11.5px;' }, u.email)),
                    el('td', {}, u.roles.map((r) => r.name).join(', ') || '—'),
                    el('td', { className: 'mono muted', style: 'font-size:12px;' }, formatDateTime(u.last_login_at)),
                    el('td', {}, u.is_active ? statusBadge('Actif', 'success') : statusBadge('Désactivé', 'neutral')),
                    canWrite
                      ? el('td', { className: 'is-right' }, el('div', { className: 'row-actions' },
                          el('button', { type: 'button', className: 'btn btn-sm', onClick: () => openPasswordModal(u) }, 'Mot de passe'),
                          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', title: 'Modifier', onClick: () => openUserModal(u, roles, load) }, icon('edit', 14)),
                          u.id !== actor.id
                            ? el('button', {
                                type: 'button',
                                className: 'btn btn-danger-ghost btn-icon btn-sm',
                                title: 'Supprimer',
                                onClick: async () => {
                                  const ok = await confirmAction({ title: 'Supprimer le compte', message: `Supprimer définitivement le compte ${u.email} ?`, confirmLabel: 'Supprimer', danger: true });
                                  if (!ok) return;
                                  await apiFetch(`/api/users/${u.id}`, { method: 'DELETE' });
                                  showToast('Compte supprimé.', 'success');
                                  load();
                                },
                              }, icon('trash', 14))
                            : null,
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

  await load();
}

function openUserModal(existing, roles, onSaved) {
  const emailInp = el('input', { type: 'email', className: 'input', value: existing?.email || '', disabled: Boolean(existing) });
  const firstInp = el('input', { className: 'input', value: existing?.first_name || '' });
  const lastInp = el('input', { className: 'input', value: existing?.last_name || '' });
  const phoneInp = el('input', { className: 'input', value: existing?.phone || '' });
  const pwInp = el('input', { type: 'password', className: 'input', placeholder: existing ? 'Laisser vide pour inchangé' : '8+ caractères' });
  const activeChk = el('input', { type: 'checkbox', checked: existing ? existing.is_active : true });

  const selectedRoleCodes = new Set((existing?.roles || []).map((r) => r.code));
  if (!existing && !selectedRoleCodes.size && roles.length) selectedRoleCodes.add('TEACHER');

  const roleCheckboxes = roles.map((r) => {
    const chk = el('input', { type: 'checkbox', checked: selectedRoleCodes.has(r.code) });
    chk.addEventListener('change', () => {
      if (chk.checked) selectedRoleCodes.add(r.code);
      else selectedRoleCodes.delete(r.code);
    });
    return el('label', { className: 'checkbox-row' }, chk, r.name);
  });

  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, existing ? 'Enregistrer' : 'Créer');

  const modal = openModal({
    title: existing ? `Modifier ${existing.email}` : 'Nouveau compte utilisateur',
    body: el(
      'div',
      { className: 'form-grid' },
      el('div', { className: 'form-field is-full' }, errBox),
      formField('Adresse e-mail', emailInp, true),
      formField('Nom', lastInp),
      formField('Prénom', firstInp),
      formField('Téléphone', phoneInp),
      formField(existing ? 'Nouveau mot de passe (optionnel)' : 'Mot de passe initial', pwInp),
      el('div', { className: 'form-field is-full' }, el('span', { className: 'form-label' }, 'Rôles attribués'), el('div', { style: 'display:grid;grid-template-columns:repeat(2,1fr);gap:8px;' }, roleCheckboxes)),
      el('div', { className: 'form-field is-full' }, el('label', { className: 'checkbox-row' }, activeChk, 'Compte actif')),
    ),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      const payload = {
        first_name: firstInp.value,
        last_name: lastInp.value,
        phone: phoneInp.value,
        is_active: activeChk.checked,
        role_codes: Array.from(selectedRoleCodes),
      };
      if (!existing) payload.email = emailInp.value;
      if (pwInp.value.trim()) payload.local_password = pwInp.value.trim();

      if (existing) await apiFetch(`/api/users/${existing.id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/users', { method: 'POST', body: payload });
      showToast('Utilisateur enregistré.', 'success');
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

function openPasswordModal(user) {
  const pwInp = el('input', { type: 'password', className: 'input', placeholder: '8 caractères minimum' });
  const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Définir');
  const modal = openModal({
    title: `Mot de passe — ${user.email}`,
    body: el('div', { style: 'display:flex;flex-direction:column;gap:10px;' }, errBox, formField('Nouveau mot de passe', pwInp)),
    footer: [el('button', { type: 'button', className: 'btn', onClick: () => modal.close() }, 'Annuler'), saveBtn],
  });
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    errBox.style.display = 'none';
    try {
      await apiFetch(`/api/users/${user.id}/password`, { method: 'POST', body: { new_password: pwInp.value } });
      showToast('Mot de passe mis à jour.', 'success');
      modal.close();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      saveBtn.disabled = false;
    }
  });
}
