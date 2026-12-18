import { esc, toast } from '../utils.js';
import { adminTools } from '../admin-api.js';

export async function renderCompany(root) {
  root.innerHTML = '<p class="muted">Chargement…</p>';
  let s;
  try {
    s = await adminTools.settings();
  } catch (e) {
    root.innerHTML = '<p class="muted">Impossible de charger les informations de la société.</p>';
    toast(e.message, 'error');
    return;
  }
  const c = s.company || {};
  root.innerHTML = `
    <form class="st-wrap" id="cmpForm" novalidate>
      <div class="card st-card">
        <h3>Informations de la société</h3>
        <p class="muted">Ces valeurs apparaissent sur les devis, contrats et factures. Laissez vide si l’information n’est pas encore connue.</p>
        <div class="st-grid">
          <label class="st-field">Raison sociale
            <input type="text" id="cmpName" maxlength="200" value="${esc(c.name || '')}" placeholder="Ex. 2A SIDOF SERVICES">
          </label>
          <label class="st-field">Téléphone
            <input type="text" id="cmpPhone" maxlength="200" value="${esc(c.phone || '')}" placeholder="Ex. +229 21 00 00 00">
          </label>
          <label class="st-field">E-mail
            <input type="email" id="cmpEmail" maxlength="200" value="${esc(c.email || '')}" placeholder="Ex. contact@2asidof.bj">
          </label>
          <label class="st-field">IFU
            <input type="text" id="cmpIfu" maxlength="200" value="${esc(c.ifu || '')}" placeholder="Identifiant fiscal unique">
          </label>
          <label class="st-field">RCCM
            <input type="text" id="cmpRccm" maxlength="200" value="${esc(c.rccm || '')}" placeholder="Registre du commerce">
          </label>
          <label class="st-field">Adresse complète
            <textarea id="cmpAddress" rows="3" maxlength="200" placeholder="Ex. Cotonou, Bénin">${esc(c.address || '')}</textarea>
          </label>
        </div>
      </div>
      <div class="st-actions"><button type="submit" class="btn btn-primary" id="cmpSave">Enregistrer</button></div>
    </form>`;
  root.querySelector('#cmpForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = root.querySelector('#cmpSave');
    btn.disabled = true;
    try {
      const r = await adminTools.saveSettings({
        company: {
          name: root.querySelector('#cmpName').value.trim(),
          phone: root.querySelector('#cmpPhone').value.trim(),
          email: root.querySelector('#cmpEmail').value.trim(),
          ifu: root.querySelector('#cmpIfu').value.trim(),
          rccm: root.querySelector('#cmpRccm').value.trim(),
          address: root.querySelector('#cmpAddress').value.trim(),
        },
      });
      const cr = r.company || {};
      root.querySelector('#cmpName').value = cr.name || '';
      root.querySelector('#cmpPhone').value = cr.phone || '';
      root.querySelector('#cmpEmail').value = cr.email || '';
      root.querySelector('#cmpIfu').value = cr.ifu || '';
      root.querySelector('#cmpRccm').value = cr.rccm || '';
      root.querySelector('#cmpAddress').value = cr.address || '';
      toast('Informations enregistrées');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}
