import { apiFetch, getSessionToken, hasNativeBridge, readFileAsBase64, saveExport } from '../api.js';
import {
  clearNode,
  confirmAction,
  el,
  formField,
  formatBytes,
  icon,
  showToast,
} from '../dom.js';
import { hasPerm } from '../shell.js';

export async function renderSettings(container, { actor, refreshSchoolName }) {
  const canManage = hasPerm(actor, 'settings:manage');

  async function load() {
    const data = await apiFetch('/api/settings');
    render(data.settings, data.stats);
  }

  function render(settings, stats) {
    clearNode(container);
    container.appendChild(
      el(
        'div',
        { className: 'page-header' },
        el(
          'div',
          {},
          el('h1', { className: 'page-title' }, 'Établissement & Base SQLite'),
          el('p', { className: 'page-subtitle' }, 'Configuration générale, sauvegarde hors-ligne et restauration SQLite.'),
        ),
      ),
    );

    const nameInp = el('input', { className: 'input', value: settings.school_name || '', disabled: !canManage });
    const typeSel = el('select', { className: 'select', disabled: !canManage },
      el('option', { value: 'LYCEE_COLLEGE' }, 'Lycée & Collège'),
      el('option', { value: 'COLLEGE' }, 'Collège'),
      el('option', { value: 'LYCEE' }, 'Lycée'),
      el('option', { value: 'PRIMAIRE' }, 'Primaire'),
      el('option', { value: 'COMPLEXE' }, 'Complexe scolaire'),
    );
    typeSel.value = settings.school_type || 'LYCEE_COLLEGE';
    const sysSel = el('select', { className: 'select', disabled: !canManage },
      el('option', { value: 'TRIMESTER' }, 'Trimestriel'),
      el('option', { value: 'SEMESTER' }, 'Semestriel'),
    );
    sysSel.value = settings.academic_system || 'TRIMESTER';
    const scaleSel = el('select', { className: 'select', disabled: !canManage },
      el('option', { value: '20' }, 'Sur 20'),
      el('option', { value: '10' }, 'Sur 10'),
      el('option', { value: '100' }, 'Sur 100'),
    );
    scaleSel.value = String(settings.grading_scale || 20);
    const currInp = el('input', { className: 'input', value: settings.currency || 'EUR', disabled: !canManage });
    const phoneInp = el('input', { className: 'input', value: settings.phone || '', disabled: !canManage });
    const emailInp = el('input', { type: 'email', className: 'input', value: settings.email || '', disabled: !canManage });
    const addrInp = el('input', { className: 'input', value: settings.address || '', disabled: !canManage });
    const errBox = el('div', { className: 'alert-banner is-danger', style: 'display:none;' });

    const saveBtn = canManage
      ? el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: async () => {
            saveBtn.disabled = true;
            errBox.style.display = 'none';
            try {
              const updated = await apiFetch('/api/settings', {
                method: 'PUT',
                body: {
                  school_name: nameInp.value,
                  school_type: typeSel.value,
                  academic_system: sysSel.value,
                  grading_scale: Number(scaleSel.value),
                  currency: currInp.value,
                  phone: phoneInp.value,
                  email: emailInp.value,
                  address: addrInp.value,
                },
              });
              refreshSchoolName(updated.school_name);
              showToast('Paramètres de l’établissement enregistrés.', 'success');
              load();
            } catch (err) {
              errBox.textContent = err.message;
              errBox.style.display = 'block';
            } finally {
              saveBtn.disabled = false;
            }
          },
        }, 'Enregistrer les paramètres')
      : null;

    const schoolCard = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Identité de l’établissement'), saveBtn),
      el(
        'div',
        { className: 'card-body' },
        el(
          'div',
          { className: 'form-grid' },
          el('div', { className: 'form-field is-full' }, errBox),
          formField('Nom officiel', nameInp, true),
          formField('Type', typeSel),
          formField('Système scolaire', sysSel),
          formField('Échelle de notation', scaleSel),
          formField('Devise', currInp),
          formField('Téléphone', phoneInp),
          formField('E-mail officiel', emailInp),
          formField('Adresse complète', addrInp, true),
        ),
      ),
    );

    // Carte SQLite & Sauvegardes
    const counts = stats.counts || {};
    const restoreInp = el('input', { type: 'file', accept: '.db,.sqlite', style: 'display:none;' });
    restoreInp.addEventListener('change', async () => {
      const file = restoreInp.files?.[0];
      if (!file) return;
      const ok = await confirmAction({
        title: 'Restaurer une sauvegarde SQLite',
        message: 'La base locale actuelle sera remplacée par le fichier sélectionné (une copie de sécurité est conservée). Continuer ?',
        confirmLabel: 'Restaurer',
        danger: true,
      });
      if (!ok) {
        restoreInp.value = '';
        return;
      }
      try {
        const b64 = await readFileAsBase64(file);
        await apiFetch('/api/settings/restore', { method: 'POST', body: { file_base64: b64 } });
        showToast('Base SQLite restaurée avec succès.', 'success');
        load();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        restoreInp.value = '';
      }
    });

    const dbCard = el(
      'div',
      { className: 'card' },
      el('div', { className: 'card-header' }, el('h3', { className: 'card-title' }, 'Base de données SQLite')),
      el(
        'div',
        { className: 'card-body', style: 'display:flex;flex-direction:column;gap:14px;' },
        el(
          'div',
          { className: 'kv-list' },
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Emplacement'), el('span', { className: 'kv-val mono', style: 'font-size:11.5px;word-break:break-all;' }, stats.db_path)),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Taille sur disque'), el('span', { className: 'kv-val mono' }, formatBytes(stats.size_bytes))),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Élèves / Enseignants'), el('span', { className: 'kv-val mono' }, `${counts.students ?? 0} / ${counts.teachers ?? 0}`)),
          el('div', { className: 'kv-row' }, el('span', { className: 'kv-key' }, 'Classes / Évaluations / Bulletins'), el('span', { className: 'kv-val mono' }, `${counts.classes ?? 0} / ${counts.assessments ?? 0} / ${counts.report_cards ?? 0}`)),
        ),
        canManage
          ? el(
              'div',
              { className: 'toolbar-group' },
              el('button', {
                type: 'button',
                className: 'btn btn-primary',
                onClick: async () => {
                  const r = await saveExport({
                    bridgeCall: (b, tok) => b.save_database_backup(tok),
                    httpPath: '/api/settings/backup',
                    fallbackFilename: 'academia_sauvegarde.db',
                  });
                  if (!r?.cancelled) showToast('Sauvegarde SQLite enregistrée.', 'success');
                },
              }, icon('download', 14), 'Exporter sauvegarde (.db)'),
              el('button', {
                type: 'button',
                className: 'btn',
                onClick: async () => {
                  if (hasNativeBridge()) {
                    const ok = await confirmAction({
                      title: 'Restaurer une sauvegarde SQLite',
                      message: 'La base locale actuelle sera remplacée par le fichier choisi. Continuer ?',
                      confirmLabel: 'Choisir le fichier…',
                      danger: true,
                    });
                    if (!ok) return;
                    const r = await window.pywebview.api.restore_database_backup(getSessionToken());
                    if (!r?.cancelled) {
                      showToast('Base SQLite restaurée.', 'success');
                      load();
                    }
                  } else {
                    restoreInp.click();
                  }
                },
              }, icon('upload', 14), 'Restaurer (.db)'),
              restoreInp,
              el('button', {
                type: 'button',
                className: 'btn',
                onClick: async () => {
                  const res = await apiFetch('/api/demo/seed', { method: 'POST', body: {} });
                  showToast(res.message || 'Données de démonstration vérifiées.', res.seeded ? 'success' : 'info');
                  load();
                },
              }, 'Charger données démo'),
            )
          : null,
      ),
    );

    container.appendChild(el('div', { className: 'split-2' }, schoolCard, dbCard));
  }

  await load();
}
