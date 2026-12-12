import { apiFetch } from '../api.js';
import { clearNode, el, formField, showToast } from '../dom.js';

export async function renderProfile(container, { actor, refreshActor }) {
  clearNode(container);

  container.appendChild(
    el(
      'div',
      { className: 'page-header' },
      el('div', {}, el('h1', { className: 'page-title' }, 'Mon profil & Sécurité'), el('p', { className: 'page-subtitle' }, `${actor.email} • ${(actor.role_names || []).join(', ')}`)),
    ),
  );

  const firstInp = el('input', { className: 'input', value: actor.first_name || '' });
  const lastInp = el('input', { className: 'input', value: actor.last_name || '' });
  const phoneInp = el('input', { className: 'input', value: actor.phone || '' });
  const profErr = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const saveProfBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Mettre à jour mon profil');

  saveProfBtn.addEventListener('click', async () => {
    saveProfBtn.disabled = true;
    profErr.style.display = 'none';
    try {
      const updated = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: { first_name: firstInp.value, last_name: lastInp.value, phone: phoneInp.value },
      });
      refreshActor(updated);
      showToast('Profil mis à jour.', 'success');
    } catch (err) {
      profErr.textContent = err.message;
      profErr.style.display = 'block';
    } finally {
      saveProfBtn.disabled = false;
    }
  });

  const curPw = el('input', { type: 'password', className: 'input' });
  const newPw = el('input', { type: 'password', className: 'input', placeholder: '8 caractères minimum' });
  const pwErr = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const savePwBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Changer le mot de passe');

  savePwBtn.addEventListener('click', async () => {
    savePwBtn.disabled = true;
    pwErr.style.display = 'none';
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: { current_password: curPw.value, new_password: newPw.value },
      });
      curPw.value = '';
      newPw.value = '';
      showToast('Mot de passe modifié avec succès.', 'success');
    } catch (err) {
      pwErr.textContent = err.message;
      pwErr.style.display = 'block';
    } finally {
      savePwBtn.disabled = false;
    }
  });

  container.appendChild(
    el(
      'div',
      { className: 'split-2' },
      el(
        'div',
        { className: 'card' },
        el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Informations personnelles'), saveProfBtn),
        el('div', { className: 'card-body' }, el('div', { className: 'form-grid' }, el('div', { className: 'form-field is-full' }, profErr), formField('Prénom', firstInp), formField('Nom', lastInp), formField('Téléphone', phoneInp, true))),
      ),
      el(
        'div',
        { className: 'card' },
        el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Mot de passe local'), savePwBtn),
        el('div', { className: 'card-body' }, el('div', { className: 'form-grid' }, el('div', { className: 'form-field is-full' }, pwErr), formField('Mot de passe actuel', curPw, true), formField('Nouveau mot de passe', newPw, true))),
      ),
    ),
  );
}
