import { apiFetch } from '../api.js';
import { clearNode, el, emptyState, formatDateTime, selectOptions } from '../dom.js';

export async function renderAudit(container) {
  let state = {
    search: '',
    action: '',
    entity_type: '',
    limit: 50,
    offset: 0,
  };

  async function load() {
    const qs = new URLSearchParams({
      search: state.search,
      action: state.action,
      entity_type: state.entity_type,
      limit: String(state.limit),
      offset: String(state.offset),
    });
    const res = await apiFetch(`/api/audit-logs?${qs.toString()}`);
    render(res);
  }

  function render(res) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Journal d’audit & Sécurité'),
          el('p', { className: 'page-subtitle' }, `${res.total} événement(s) tracé(s) dans SQLite.`),
        ),
      ),
    );

    const searchInp = el('input', { className: 'input input-sm', style: 'min-width:220px;', value: state.search, placeholder: 'E-mail, action, détails…' });
    searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.search = searchInp.value; state.offset = 0; load(); } });

    const actionSel = el('select', { className: 'select input-sm' });
    selectOptions(actionSel, (res.actions || []).map((a) => ({ code: a })), 'code', (a) => a.code, 'Toutes actions');
    actionSel.value = state.action;
    actionSel.addEventListener('change', () => { state.action = actionSel.value; state.offset = 0; load(); });

    const entSel = el('select', { className: 'select input-sm' });
    selectOptions(entSel, (res.entity_types || []).map((e) => ({ code: e })), 'code', (e) => e.code, 'Toutes entités');
    entSel.value = state.entity_type;
    entSel.addEventListener('change', () => { state.entity_type = entSel.value; state.offset = 0; load(); });

    const card = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('div', { className: 'toolbar-group' }, searchInp, actionSel, entSel, el('button', { type: 'button', className: 'btn btn-sm', onClick: () => { state.search = searchInp.value; state.offset = 0; load(); } }, 'Filtrer'))),
    );

    if (!res.items.length) {
      card.appendChild(emptyState({ title: 'Aucune trace d’audit trouvée' }));
    } else {
      card.appendChild(
        el(
          'div',
          { className: 'table-wrap' },
          el(
            'table',
            { className: 'table' },
            el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Acteur'), el('th', {}, 'Action'), el('th', {}, 'Entité'), el('th', {}, 'Détails'))),
            el(
              'tbody',
              {},
              res.items.map((it) =>
                el(
                  'tr',
                  {},
                  el('td', { className: 'mono muted', style: 'white-space:nowrap;font-size:12px;' }, formatDateTime(it.created_at)),
                  el('td', {}, el('div', { style: 'font-weight:500;' }, it.actor_name || it.actor_email), el('div', { className: 'muted', style: 'font-size:11.5px;' }, it.actor_email)),
                  el('td', { className: 'mono', style: 'font-size:12px;font-weight:600;' }, it.action),
                  el('td', { className: 'mono muted', style: 'font-size:12px;' }, `${it.entity_type}${it.entity_id ? ` #${it.entity_id}` : ''}`),
                  el('td', { className: 'mono muted', style: 'font-size:11.5px;max-width:340px;' }, it.details ? JSON.stringify(it.details) : '—'),
                ),
              ),
            ),
          ),
        ),
      );

      if (res.total > state.limit) {
        card.appendChild(
          el(
            'div',
            { className: 'card-header', style: 'border-top:1px solid var(--border-hairline);border-bottom:0;' },
            el('span', { className: 'muted', style: 'font-size:12px;' }, `Affichage ${state.offset + 1}–${Math.min(res.total, state.offset + state.limit)} sur ${res.total}`),
            el(
              'div',
              { className: 'toolbar-group' },
              el('button', { type: 'button', className: 'btn btn-sm', disabled: state.offset <= 0, onClick: () => { state.offset = Math.max(0, state.offset - state.limit); load(); } }, 'Précédent'),
              el('button', { type: 'button', className: 'btn btn-sm', disabled: state.offset + state.limit >= res.total, onClick: () => { state.offset += state.limit; load(); } }, 'Suivant'),
            ),
          ),
        );
      }
    }

    container.appendChild(card);
  }

  await load();
}
