// Utilitaires DOM sûrs (textContent / création programmatique sans innerHTML non fiable).

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  dashboard: ['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'],
  calendar: ['M8 2v4', 'M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'],
  classes: ['M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20'],
  students: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  teachers: ['M22 10v6', 'M2 10l10-5 10 5-10 5z', 'M6 12v5c3 3 9 3 12 0v-5'],
  guardians: ['M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2', 'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M23 21v-2a4 4 0 0 0-3-3.87'],
  subjects: ['M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25'],
  clock: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M12 6v6l4 2'],
  grades: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M16 13H8', 'M16 17H8', 'M10 9H8'],
  reportCards: ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  users: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  audit: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M12 18v-6', 'M9 15h6'],
  settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'],
  sun: ['M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z', 'M12 1v2', 'M12 21v2', 'M4.22 4.22l1.42 1.42', 'M18.36 18.36l1.42 1.42', 'M1 12h2', 'M21 12h2', 'M4.22 19.78l1.42-1.42', 'M18.36 5.64l1.42-1.42'],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'],
  plus: ['M12 5v14', 'M5 12h14'],
  edit: ['M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7', 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z'],
  trash: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  panel: ['M3 3h18v18H3z', 'M9 3v18'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  check: ['M20 6L9 17l-5-5'],
  copy: ['M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2', 'M16 4h2a2 2 0 0 1 2 2v4', 'M8 2h8v4H8z'],
};

export function icon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const paths = ICON_PATHS[name] || [];
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className' || k === 'class') {
      node.className = String(v);
    } else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'value') {
      node.value = String(v);
    } else if (k === 'checked') {
      node.checked = Boolean(v);
    } else if (k === 'disabled') {
      node.disabled = Boolean(v);
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const appendChild = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) {
      c.forEach(appendChild);
    } else if (c instanceof Node) {
      node.appendChild(c);
    } else {
      node.appendChild(document.createTextNode(String(c)));
    }
  };
  children.forEach(appendChild);
  return node;
}

export function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function showToast(message, variant = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const t = el(
    'div',
    { className: `toast is-${variant}` },
    el('span', {}, String(message)),
    el(
      'button',
      {
        type: 'button',
        className: 'btn btn-ghost btn-icon btn-sm',
        'aria-label': 'Fermer',
        onClick: () => t.remove(),
      },
      icon('close', 14),
    ),
  );
  root.appendChild(t);
  setTimeout(() => {
    if (t.isConnected) t.remove();
  }, 4200);
}

export function statusBadge(label, variant = 'neutral') {
  return el('span', { className: `status-badge status-${variant}` }, label);
}

export function emptyState({ title, description, actionLabel, onAction }) {
  return el(
    'div',
    { className: 'empty-state' },
    el('div', { className: 'empty-title' }, title),
    description ? el('div', { className: 'empty-desc' }, description) : null,
    actionLabel && onAction
      ? el('button', { type: 'button', className: 'btn btn-primary', onClick: onAction }, actionLabel)
      : null,
  );
}

export function loadingSkeleton(rows = 5) {
  return el(
    'div',
    { className: 'skeleton-list' },
    Array.from({ length: rows }, () => el('div', { className: 'skeleton-row' })),
  );
}

export function openModal({ title, body, footer, large = false, onClose }) {
  const root = document.getElementById('modal-root');
  clearNode(root);

  const close = () => {
    clearNode(root);
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };

  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    el(
      'div',
      { className: `modal-dialog ${large ? 'is-lg' : ''}`, role: 'dialog', 'aria-modal': 'true' },
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title' }, title),
        el(
          'button',
          { type: 'button', className: 'btn btn-ghost btn-icon', 'aria-label': 'Fermer', onClick: close },
          icon('close', 16),
        ),
      ),
      el('div', { className: 'modal-body' }, body),
      footer ? el('div', { className: 'modal-footer' }, footer) : null,
    ),
  );
  root.appendChild(backdrop);
  return { close };
}

export function confirmAction({ title, message, confirmLabel = 'Confirmer', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      modal.close();
      resolve(val);
    };
    const modal = openModal({
      title,
      body: el('p', { style: 'margin:0;' }, message),
      footer: [
        el('button', { type: 'button', className: 'btn', onClick: () => finish(false) }, 'Annuler'),
        el(
          'button',
          {
            type: 'button',
            className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
            onClick: () => finish(true),
          },
          confirmLabel,
        ),
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
  });
}

export async function runWithForceDeleteConfirm({ actionFn, title, forceTitle }) {
  try {
    await actionFn(false);
    return true;
  } catch (err) {
    if (err && err.status === 409) {
      const ok = await confirmAction({
        title: forceTitle || title || 'Confirmer la suppression définitive',
        message: err.message,
        confirmLabel: 'Supprimer définitivement',
        danger: true,
      });
      if (!ok) return false;
      await actionFn(true);
      return true;
    }
    throw err;
  }
}

export function formatDateTime(ms) {
  if (!ms) return '—';
  try {
    return new Date(Number(ms)).toLocaleString('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch {
    return String(ms);
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(2)} Mo`;
}

export function initials(firstName, lastName) {
  const a = (firstName || '').trim().charAt(0).toUpperCase();
  const b = (lastName || '').trim().charAt(0).toUpperCase();
  return `${a}${b}` || '?';
}

export function formField(label, inputEl, full = false) {
  return el(
    'div',
    { className: `form-field ${full ? 'is-full' : ''}` },
    el('label', { className: 'form-label' }, label),
    inputEl,
  );
}

export function selectOptions(selectEl, items, valueKey = 'id', labelFn = (x) => x.name, emptyLabel = null) {
  clearNode(selectEl);
  if (emptyLabel !== null) {
    selectEl.appendChild(el('option', { value: '' }, emptyLabel));
  }
  for (const item of items) {
    selectEl.appendChild(el('option', { value: String(item[valueKey]) }, labelFn(item)));
  }
}
