import { apiFetch, setSessionToken } from './api.js';
import { clearNode, el, icon, initials, loadingSkeleton, showToast } from './dom.js';

export const NAV_SECTIONS = [
  {
    label: 'Pilotage',
    items: [
      { id: 'dashboard', label: 'Tableau de bord', icon: 'dashboard', perm: null },
      { id: 'academic_years', label: 'Années & Périodes', icon: 'calendar', perm: 'academic_years:read' },
      { id: 'classes', label: 'Classes & Salles', icon: 'classes', perm: 'classes:read' },
    ],
  },
  {
    label: 'Scolarité',
    items: [
      { id: 'students', label: 'Élèves & Dossiers', icon: 'students', perm: 'students:read' },
      { id: 'teachers', label: 'Enseignants', icon: 'teachers', perm: 'teachers:read' },
      { id: 'guardians', label: 'Parents & Tuteurs', icon: 'guardians', perm: 'guardians:read' },
      { id: 'subjects', label: 'Matières & Programmes', icon: 'subjects', perm: 'subjects:read' },
    ],
  },
  {
    label: 'Pédagogie',
    items: [
      { id: 'timetable', label: 'Emplois du temps', icon: 'clock', perm: 'timetables:read' },
      { id: 'grades', label: 'Évaluations & Notes', icon: 'grades', perm: 'grades:read' },
      { id: 'report_cards', label: 'Bulletins PDF & Word', icon: 'reportCards', perm: 'report_cards:read' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { id: 'users', label: 'Comptes utilisateurs', icon: 'users', perm: 'users:read' },
      { id: 'roles', label: 'Rôles & Permissions', icon: 'shield', perm: 'roles:read' },
      { id: 'audit', label: 'Journal d’audit', icon: 'audit', perm: 'audit:read' },
      { id: 'settings', label: 'Établissement & SQLite', icon: 'settings', perm: 'settings:read' },
    ],
  },
];

export function hasPerm(actor, perm) {
  if (!perm) return true;
  return Array.isArray(actor?.permissions) && actor.permissions.includes(perm);
}

export function createShell(root, { actor, school, preferences, views, onLogout }) {
  let currentRoute = 'dashboard';
  let routeContext = {};
  let collapsed = Boolean(preferences?.sidebar_collapsed);
  let theme = preferences?.appearance_mode === 'Dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);

  const visibleItems = [];
  for (const sec of NAV_SECTIONS) {
    for (const item of sec.items) {
      if (hasPerm(actor, item.perm)) visibleItems.push(item);
    }
  }
  visibleItems.push({ id: 'profile', label: 'Mon profil', icon: 'users', perm: null });

  const shellEl = el('div', { className: `shell ${collapsed ? 'is-collapsed' : ''}` });
  const sidebarNav = el('nav', { className: 'sidebar-nav', 'aria-label': 'Navigation principale' });
  const breadcrumbCurrent = el('span', { className: 'breadcrumb-current' }, 'Tableau de bord');
  const breadcrumbRoot = el('span', { className: 'breadcrumb-root' }, school?.school_name || 'Académia');
  const viewHost = el('div', { className: 'view-container' });
  const viewScroll = el('main', { className: 'view-scroll' }, viewHost);

  const themeBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost btn-icon',
    title: 'Basculer le thème clair / sombre',
    'aria-label': 'Basculer le thème',
  });
  const syncThemeIcon = () => {
    clearNode(themeBtn);
    themeBtn.appendChild(icon(theme === 'dark' ? 'sun' : 'moon', 16));
  };
  syncThemeIcon();

  themeBtn.addEventListener('click', async () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    syncThemeIcon();
    try {
      await apiFetch('/api/preferences', {
        method: 'POST',
        body: { appearance_mode: theme === 'dark' ? 'Dark' : 'Light' },
      });
    } catch {
      // non bloquant
    }
  });

  const collapseBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-ghost btn-icon',
      title: 'Réduire ou étendre le menu',
      'aria-label': 'Réduire ou étendre le menu',
      onClick: async () => {
        collapsed = !collapsed;
        shellEl.classList.toggle('is-collapsed', collapsed);
        try {
          await apiFetch('/api/preferences', {
            method: 'POST',
            body: { sidebar_collapsed: collapsed },
          });
        } catch {
          // non bloquant
        }
      },
    },
    icon('panel', 16),
  );

  const navButtons = new Map();

  function buildNav() {
    clearNode(sidebarNav);
    navButtons.clear();
    for (const sec of NAV_SECTIONS) {
      const items = sec.items.filter((it) => hasPerm(actor, it.perm));
      if (!items.length) continue;
      const sectionEl = el(
        'div',
        { className: 'nav-section' },
        el('div', { className: 'nav-section-label' }, sec.label),
      );
      for (const item of items) {
        const btn = el(
          'button',
          {
            type: 'button',
            className: `nav-item ${currentRoute === item.id ? 'is-active' : ''}`,
            title: item.label,
            onClick: () => navigate(item.id),
          },
          icon(item.icon, 16),
          el('span', { className: 'nav-label' }, item.label),
        );
        navButtons.set(item.id, btn);
        sectionEl.appendChild(btn);
      }
      sidebarNav.appendChild(sectionEl);
    }
  }

  async function navigate(routeId, ctx = {}) {
    const target = views[routeId] ? routeId : 'dashboard';
    currentRoute = target;
    routeContext = ctx || {};
    for (const [id, btn] of navButtons.entries()) {
      btn.classList.toggle('is-active', id === target);
    }
    const meta = visibleItems.find((i) => i.id === target);
    breadcrumbCurrent.textContent = meta ? meta.label : 'Tableau de bord';
    clearNode(viewHost);
    viewHost.appendChild(loadingSkeleton(6));
    viewScroll.scrollTop = 0;

    try {
      await views[target](viewHost, {
        actor,
        school,
        context: routeContext,
        navigate,
        refreshSchoolName: (name) => {
          breadcrumbRoot.textContent = name || 'Académia';
        },
        refreshActor: (updatedActor) => {
          Object.assign(actor, updatedActor);
          userNameEl.textContent = actor.full_name;
          userAvatarEl.textContent = initials(actor.first_name, actor.last_name);
        },
      });
    } catch (err) {
      clearNode(viewHost);
      viewHost.appendChild(
        el(
          'div',
          { className: 'alert-banner is-danger' },
          `Impossible de charger la vue : ${err.message || err}`,
        ),
      );
    }
  }

  const userAvatarEl = el('div', { className: 'avatar' }, initials(actor.first_name, actor.last_name));
  const userNameEl = el('div', { className: 'sidebar-user-name' }, actor.full_name);

  const sidebar = el(
    'aside',
    { className: 'sidebar' },
    el(
      'div',
      { className: 'sidebar-header' },
      el(
        'div',
        { className: 'brand' },
        el('div', { className: 'brand-logo' }, 'A'),
        el(
          'div',
          { className: 'brand-text' },
          el('div', { className: 'brand-name' }, 'Académia'),
          el('div', { className: 'brand-sub' }, 'Gestion scolaire'),
        ),
      ),
      collapseBtn,
    ),
    sidebarNav,
    el(
      'div',
      { className: 'sidebar-footer' },
      el(
        'button',
        {
          type: 'button',
          className: 'sidebar-user',
          title: 'Mon profil & mot de passe',
          onClick: () => navigate('profile'),
        },
        userAvatarEl,
        el(
          'div',
          { className: 'sidebar-user-meta' },
          userNameEl,
          el('div', { className: 'sidebar-user-role' }, actor.primary_role_name || 'Utilisateur'),
        ),
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'nav-item',
          title: 'Se déconnecter',
          onClick: async () => {
            try {
              await apiFetch('/api/auth/logout', { method: 'POST', body: {} });
            } catch {
              // ignore
            }
            setSessionToken(null);
            onLogout();
          },
        },
        icon('logout', 16),
        el('span', { className: 'nav-label' }, 'Déconnexion'),
      ),
    ),
  );

  const cmdTrigger = el(
    'button',
    {
      type: 'button',
      className: 'cmd-trigger',
      onClick: () => openCommandPalette(),
    },
    icon('search', 14),
    el('span', {}, 'Recherche rapide…'),
    el('span', { className: 'kbd' }, 'Ctrl+K'),
  );

  const topbar = el(
    'header',
    { className: 'topbar' },
    el(
      'div',
      { className: 'topbar-left' },
      el(
        'div',
        { className: 'breadcrumb' },
        breadcrumbRoot,
        el('span', { className: 'breadcrumb-sep' }, '/'),
        breadcrumbCurrent,
      ),
    ),
    el('div', { className: 'topbar-actions' }, cmdTrigger, themeBtn),
  );

  shellEl.appendChild(sidebar);
  shellEl.appendChild(el('div', { className: 'main-area' }, topbar, viewScroll));
  clearNode(root);
  root.appendChild(shellEl);
  buildNav();

  // Palette Ctrl+K
  function openCommandPalette() {
    const paletteRoot = document.getElementById('palette-root');
    clearNode(paletteRoot);
    let selectedIndex = 0;
    let items = [];
    let debounceTimer = null;

    const input = el('input', {
      className: 'palette-input',
      type: 'text',
      placeholder: 'Aller à un module ou rechercher un élève, enseignant, classe…',
      autofocus: true,
    });
    const resultsEl = el('div', { className: 'palette-results' });

    const close = () => {
      clearNode(paletteRoot);
      document.removeEventListener('keydown', onPaletteKey);
    };

    const executeItem = (item) => {
      close();
      navigate(item.route, item.ctx || {});
    };

    const renderList = (groups) => {
      clearNode(resultsEl);
      items = [];
      let idx = 0;
      for (const grp of groups) {
        if (!grp.rows.length) continue;
        resultsEl.appendChild(el('div', { className: 'palette-group' }, grp.title));
        for (const r of grp.rows) {
          const itemIndex = idx++;
          const btn = el(
            'button',
            {
              type: 'button',
              className: `palette-item ${itemIndex === selectedIndex ? 'is-selected' : ''}`,
              onClick: () => executeItem(r),
            },
            el('span', { style: 'font-weight:500;' }, r.label),
            el('span', { className: 'muted', style: 'font-size:12px;' }, r.hint || ''),
          );
          items.push({ ...r, btn });
          resultsEl.appendChild(btn);
        }
      }
      if (!items.length) {
        resultsEl.appendChild(el('div', { className: 'empty-state', style: 'padding:22px;' }, 'Aucun résultat trouvé.'));
      }
    };

    const updateResults = async (q) => {
      const qLow = q.trim().toLowerCase();
      const navMatches = visibleItems
        .filter((it) => !qLow || it.label.toLowerCase().includes(qLow))
        .slice(0, 6)
        .map((it) => ({ label: it.label, hint: 'Module', route: it.id }));

      const groups = [{ title: 'Navigation', rows: navMatches }];
      if (qLow.length >= 2) {
        try {
          const res = await apiFetch(`/api/search?q=${encodeURIComponent(q.trim())}`);
          if (res.students?.length && hasPerm(actor, 'students:read')) {
            groups.push({
              title: 'Élèves',
              rows: res.students.map((s) => ({
                label: `${s.last_name} ${s.first_name} (${s.matricule})`,
                hint: s.class_name || 'Non inscrit',
                route: 'students',
                ctx: { studentId: s.id },
              })),
            });
          }
          if (res.teachers?.length && hasPerm(actor, 'teachers:read')) {
            groups.push({
              title: 'Enseignants',
              rows: res.teachers.map((t) => ({
                label: `${t.last_name} ${t.first_name}`,
                hint: t.specialty || t.employee_code,
                route: 'teachers',
                ctx: { search: t.last_name },
              })),
            });
          }
          if (res.classes?.length && hasPerm(actor, 'classes:read')) {
            groups.push({
              title: 'Classes',
              rows: res.classes.map((c) => ({
                label: c.name,
                hint: `${c.level_name} • ${c.academic_year_name}`,
                route: 'timetable',
                ctx: { classId: c.id },
              })),
            });
          }
        } catch {
          // ignore search failure
        }
      }
      selectedIndex = 0;
      renderList(groups);
    };

    const onPaletteKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        close();
      } else if (ev.key === 'ArrowDown' && items.length) {
        ev.preventDefault();
        selectedIndex = (selectedIndex + 1) % items.length;
        items.forEach((it, i) => it.btn.classList.toggle('is-selected', i === selectedIndex));
      } else if (ev.key === 'ArrowUp' && items.length) {
        ev.preventDefault();
        selectedIndex = (selectedIndex - 1 + items.length) % items.length;
        items.forEach((it, i) => it.btn.classList.toggle('is-selected', i === selectedIndex));
      } else if (ev.key === 'Enter' && items[selectedIndex]) {
        ev.preventDefault();
        executeItem(items[selectedIndex]);
      }
    };
    document.addEventListener('keydown', onPaletteKey);

    input.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => updateResults(input.value), 120);
    });

    const backdrop = el(
      'div',
      {
        className: 'palette-backdrop',
        onClick: (e) => {
          if (e.target === backdrop) close();
        },
      },
      el(
        'div',
        { className: 'palette-box', role: 'dialog', 'aria-label': 'Palette de commandes' },
        el('div', { className: 'palette-input-wrap' }, icon('search', 16), input, el('span', { className: 'kbd' }, 'Échap')),
        resultsEl,
      ),
    );
    paletteRoot.appendChild(backdrop);
    setTimeout(() => input.focus(), 10);
    updateResults('');
  }

  const onGlobalKey = (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      openCommandPalette();
    }
  };
  document.addEventListener('keydown', onGlobalKey);

  navigate('dashboard');
  return {
    navigate,
    destroy: () => document.removeEventListener('keydown', onGlobalKey),
  };
}
