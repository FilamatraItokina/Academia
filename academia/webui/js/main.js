import { apiFetch, setSessionToken } from './api.js';
import { renderAuthScreen } from './auth.js';
import { clearNode, el, showToast } from './dom.js';
import { createShell } from './shell.js';
import { renderAcademicYears } from './views/academic_years.js';
import { renderAudit } from './views/audit.js';
import { renderClasses } from './views/classes.js';
import { renderDashboard } from './views/dashboard.js';
import { renderGrades } from './views/grades.js';
import { renderGuardians } from './views/guardians.js';
import { renderProfile } from './views/profile.js';
import { renderReportCards } from './views/report_cards.js';
import { renderRoles } from './views/roles.js';
import { renderSettings } from './views/settings.js';
import { renderStudents } from './views/students.js';
import { renderSubjects } from './views/subjects.js';
import { renderTeachers } from './views/teachers.js';
import { renderTimetable } from './views/timetable.js';
import { renderUsers } from './views/users.js';

const VIEWS = {
  dashboard: renderDashboard,
  academic_years: renderAcademicYears,
  classes: renderClasses,
  students: renderStudents,
  teachers: renderTeachers,
  guardians: renderGuardians,
  subjects: renderSubjects,
  timetable: renderTimetable,
  grades: renderGrades,
  report_cards: renderReportCards,
  users: renderUsers,
  roles: renderRoles,
  audit: renderAudit,
  settings: renderSettings,
  profile: renderProfile,
};

let activeShell = null;

async function boot() {
  const root = document.getElementById('app-root');
  try {
    const bootstrap = await apiFetch('/api/bootstrap');
    const mode = String(bootstrap.preferences?.appearance_mode || '').toLowerCase() === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);

    const mountWorkspace = (actor) => {
      if (activeShell) activeShell.destroy();
      activeShell = createShell(root, {
        actor,
        school: bootstrap.school,
        preferences: bootstrap.preferences,
        views: VIEWS,
        onLogout: () => {
          if (activeShell) activeShell.destroy();
          activeShell = null;
          boot();
        },
      });
    };

    if (bootstrap.actor) {
      mountWorkspace(bootstrap.actor);
    } else {
      renderAuthScreen(root, bootstrap, (actor) => mountWorkspace(actor));
    }
  } catch (err) {
    clearNode(root);
    root.appendChild(
      el(
        'div',
        { className: 'auth-screen' },
        el(
          'div',
          { className: 'auth-card' },
          el('h2', { className: 'auth-title' }, 'Erreur de démarrage'),
          el('p', { className: 'alert-banner is-danger' }, err.message || String(err)),
          el('button', { type: 'button', className: 'btn btn-primary', onClick: () => boot() }, 'Réessayer'),
        ),
      ),
    );
  }
}

window.addEventListener('academia:unauthorized', () => {
  setSessionToken(null);
  showToast('Votre session a expiré. Veuillez vous reconnecter.', 'error');
  if (activeShell) {
    activeShell.destroy();
    activeShell = null;
  }
  boot();
});

boot();
