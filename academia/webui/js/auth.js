import { apiFetch, setSessionToken } from './api.js';
import { clearNode, el, formField, showToast } from './dom.js';

const DEMO_ACCOUNTS = [
  { label: 'Administrateur', email: 'admin@academia.local' },
  { label: 'Directeur', email: 'directeur@academia.local' },
  { label: 'Secrétaire', email: 'secretariat@academia.local' },
  { label: 'Enseignant (Maths)', email: 'prof.maths@academia.local' },
  { label: 'Élève', email: 'eleve.demo@academia.local' },
  { label: 'Parent', email: 'parent.demo@academia.local' },
];

export function renderAuthScreen(root, bootstrap, onAuthenticated) {
  clearNode(root);
  if (bootstrap.needs_setup) {
    renderSetupWizard(root, bootstrap, onAuthenticated);
  } else {
    renderLoginForm(root, bootstrap, onAuthenticated);
  }
}

function renderSetupWizard(root, bootstrap, onAuthenticated) {
  const schoolName = el('input', { className: 'input', value: bootstrap.school?.school_name || 'Lycée Académia', required: true });
  const schoolType = el('select', { className: 'select' },
    el('option', { value: 'LYCEE_COLLEGE' }, 'Lycée & Collège'),
    el('option', { value: 'COLLEGE' }, 'Collège'),
    el('option', { value: 'LYCEE' }, 'Lycée'),
    el('option', { value: 'PRIMAIRE' }, 'École primaire'),
    el('option', { value: 'COMPLEXE' }, 'Complexe scolaire'),
  );
  const academicSystem = el('select', { className: 'select' },
    el('option', { value: 'TRIMESTER' }, 'Trimestriel (3 trimestres)'),
    el('option', { value: 'SEMESTER' }, 'Semestriel (2 semestres)'),
  );
  const gradingScale = el('select', { className: 'select' },
    el('option', { value: '20' }, 'Sur 20'),
    el('option', { value: '10' }, 'Sur 10'),
    el('option', { value: '100' }, 'Sur 100'),
  );
  const firstName = el('input', { className: 'input', placeholder: 'Claire', required: true });
  const lastName = el('input', { className: 'input', placeholder: 'Delacroix', required: true });
  const email = el('input', { className: 'input', type: 'email', placeholder: 'admin@ecole.fr', required: true });
  const password = el('input', { className: 'input', type: 'password', placeholder: '8 caractères minimum', required: true });

  const errorBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Créer l’établissement et démarrer');
  const demoBtn = el('button', { type: 'button', className: 'btn' }, 'Charger la base de démonstration');

  demoBtn.addEventListener('click', async () => {
    demoBtn.disabled = true;
    try {
      const res = await apiFetch('/api/demo/seed', { method: 'POST', body: {} });
      showToast(res.message || 'Établissement de démonstration prêt.', 'success');
      const nextBoot = await apiFetch('/api/bootstrap');
      renderAuthScreen(root, nextBoot, onAuthenticated);
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.style.display = 'block';
    } finally {
      demoBtn.disabled = false;
    }
  });

  const form = el(
    'form',
    {
      className: 'form-grid',
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.style.display = 'none';
        submitBtn.disabled = true;
        try {
          const res = await apiFetch('/api/auth/setup', {
            method: 'POST',
            body: {
              school_name: schoolName.value,
              school_type: schoolType.value,
              academic_system: academicSystem.value,
              grading_scale: Number(gradingScale.value),
              first_name: firstName.value,
              last_name: lastName.value,
              email: email.value,
              password: password.value,
            },
          });
          setSessionToken(res.token);
          onAuthenticated(res.actor);
        } catch (err) {
          errorBox.textContent = err.message;
          errorBox.style.display = 'block';
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    formField('Nom de l’établissement', schoolName, true),
    formField('Type d’établissement', schoolType),
    formField('Système scolaire', academicSystem),
    formField('Échelle de notation', gradingScale),
    formField('Prénom administrateur', firstName),
    formField('Nom administrateur', lastName),
    formField('E-mail administrateur', email),
    formField('Mot de passe (8+ car.)', password),
    el('div', { className: 'form-field is-full', style: 'flex-direction:row;justify-content:space-between;margin-top:6px;' }, demoBtn, submitBtn),
  );

  root.appendChild(
    el(
      'div',
      { className: 'auth-screen' },
      el(
        'div',
        { className: 'auth-card is-wide' },
        el(
          'div',
          { className: 'auth-head' },
          el('div', { className: 'boot-mark' }, 'A'),
          el(
            'div',
            {},
            el('h1', { className: 'auth-title' }, 'Configuration initiale d’Académia'),
            el('p', { className: 'auth-sub' }, 'Créez votre compte administrateur local ou explorez immédiatement avec des données de démonstration.'),
          ),
        ),
        errorBox,
        form,
      ),
    ),
  );
}

function renderLoginForm(root, bootstrap, onAuthenticated) {
  const lastEmail = bootstrap.preferences?.last_email || '';
  const email = el('input', {
    className: 'input',
    type: 'email',
    value: lastEmail,
    placeholder: 'admin@academia.local',
    required: true,
  });
  const password = el('input', {
    className: 'input',
    type: 'password',
    placeholder: 'Votre mot de passe',
    required: true,
  });
  const errorBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });
  const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary', style: 'width:100%;margin-top:4px;' }, 'Se connecter');

  const form = el(
    'form',
    {
      style: 'display:flex;flex-direction:column;gap:12px;',
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.style.display = 'none';
        submitBtn.disabled = true;
        try {
          const res = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: { email: email.value, password: password.value },
          });
          setSessionToken(res.token);
          onAuthenticated(res.actor);
        } catch (err) {
          errorBox.textContent = err.message;
          errorBox.style.display = 'block';
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    formField('Adresse e-mail', email),
    formField('Mot de passe', password),
    submitBtn,
  );

  const demoBox = el(
    'div',
    { className: 'demo-box' },
    el('div', { style: 'font-weight:600;' }, 'Comptes de démonstration (mot de passe : Academia2026!)'),
    el(
      'div',
      { className: 'demo-accounts' },
      DEMO_ACCOUNTS.map((acc) =>
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm',
            onClick: () => {
              email.value = acc.email;
              password.value = 'Academia2026!';
              password.focus();
            },
          },
          acc.label,
        ),
      ),
    ),
  );

  root.appendChild(
    el(
      'div',
      { className: 'auth-screen' },
      el(
        'div',
        { className: 'auth-card' },
        el(
          'div',
          { className: 'auth-head' },
          el('div', { className: 'boot-mark' }, 'A'),
          el(
            'div',
            {},
            el('h1', { className: 'auth-title' }, bootstrap.school?.school_name || 'Académia'),
            el('p', { className: 'auth-sub' }, 'Connexion à l’espace de gestion scolaire'),
          ),
        ),
        errorBox,
        form,
        demoBox,
      ),
    ),
  );
}
