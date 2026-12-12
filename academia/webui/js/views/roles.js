import { apiFetch } from '../api.js';
import { clearNode, el, showToast, statusBadge } from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderRoles(container, { actor }) {
  const canManage = hasPerm(actor, 'roles:manage');

  async function load() {
    const data = await apiFetch('/api/roles');
    render(data.roles || [], data.permissions || []);
  }

  function render(roles, permissions) {
    clearNode(container);
    let selectedRole = roles[0] || null;

    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Rôles & Matrice des permissions'),
          el('p', { className: 'page-subtitle' }, `${roles.length} rôles système et ${permissions.length} permissions granulaires.`),
        ),
      ),
    );

    const roleListEl = el('div', { className: 'card' });
    const matrixEl = el('div', { className: 'card' });

    function renderLeft() {
      clearNode(roleListEl);
      roleListEl.appendChild(el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Rôles système')));
      roleListEl.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el(
              'tbody',
              {},
              roles.map((r) =>
                el(
                  'tr',
                  {
                    className: selectedRole?.id === r.id ? 'is-selected' : '',
                    style: 'cursor:pointer;',
                    onClick: () => {
                      selectedRole = r;
                      renderLeft();
                      renderRight();
                    },
                  },
                  el('td', {}, el('div', { style: 'font-weight:600;' }, r.name), el('div', { className: 'muted', style: 'font-size:11.5px;' }, r.description)),
                  el('td', { className: 'is-right mono' }, statusBadge(`${r.permissions.length}`, 'neutral')),
                ),
              ),
            ),
          ),
        ),
      );
    }

    function renderRight() {
      clearNode(matrixEl);
      if (!selectedRole) return;
      const checkedSet = new Set(selectedRole.permissions);
      const groups = new Map();
      for (const p of permissions) {
        if (!groups.has(p.module)) groups.set(p.module, []);
        groups.get(p.module).push(p);
      }

      const saveBtn = canManage
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                saveBtn.disabled = true;
                try {
                  const res = await apiFetch(`/api/roles/${selectedRole.id}/permissions`, {
                    method: 'PUT',
                    body: { permission_codes: Array.from(checkedSet) },
                  });
                  selectedRole.permissions = res.permissions;
                  showToast(`Permissions du rôle « ${selectedRole.name} » enregistrées.`, 'success');
                  renderLeft();
                } catch (err) {
                  showToast(err.message, 'error');
                } finally {
                  saveBtn.disabled = false;
                }
              },
            },
            'Enregistrer les permissions',
          )
        : null;

      matrixEl.appendChild(
        el(
          'div',
          { className: 'card-header' },
          el('div', {}, el('h3', { className: 'card-title' }, `Permissions — ${selectedRole.name}`), el('div', { className: 'muted', style: 'font-size:12px;' }, selectedRole.code)),
          saveBtn,
        ),
      );

      const body = el('div', { className: 'card-body', style: 'display:flex;flex-direction:column;gap:14px;' });
      for (const [mod, perms] of groups.entries()) {
        body.appendChild(
          el(
            'div',
            { style: 'display:flex;flex-direction:column;gap:6px;padding-bottom:10px;border-bottom:1px solid var(--border-hairline);' },
            el('strong', { style: 'font-size:12.5px;' }, mod),
            el(
              'div',
              { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;' },
              perms.map((p) => {
                const chk = el('input', {
                  type: 'checkbox',
                  checked: checkedSet.has(p.code),
                  disabled: !canManage,
                  onChange: () => {
                    if (chk.checked) checkedSet.add(p.code);
                    else checkedSet.delete(p.code);
                  },
                });
                return el(
                  'label',
                  { className: 'checkbox-row', style: 'align-items:flex-start;' },
                  chk,
                  el('span', {}, el('div', { style: 'font-size:12.5px;font-weight:500;' }, p.description), el('div', { className: 'mono muted', style: 'font-size:11px;' }, p.code)),
                );
              }),
            ),
          ),
        );
      }
      matrixEl.appendChild(body);
    }

    renderLeft();
    renderRight();
    container.appendChild(el('div', { className: 'split-2' }, roleListEl, matrixEl));
  }

  await load();
}
