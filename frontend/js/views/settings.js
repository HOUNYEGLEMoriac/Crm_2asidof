import { esc, toast } from '../utils.js';
import { adminTools } from '../admin-api.js';

const NL = String.fromCharCode(10);
const lines = (t) => String(t || '').split(NL).map((x) => x.trim()).filter(Boolean);

export async function renderSettings(root) {
  root.innerHTML = '<p class="muted">Chargement…</p>';
  let s;
  try {
    s = await adminTools.settings();
  } catch (e) {
    root.innerHTML = '<p class="muted">Impossible de charger les paramètres.</p>';
    toast(e.message, 'error');
    return;
  }
  root.innerHTML = `
    <form class="st-wrap" id="stForm" novalidate>
      <div class="card st-card">
        <h3>Session</h3>
        <p class="muted">Durée pendant laquelle un utilisateur reste connecté. Elle s’applique aux prochaines connexions.</p>
        <label class="st-field">Durée de session (heures, de 1 à 72)
          <input type="number" id="stHours" min="1" max="72" step="1" value="${esc(s.session_hours)}">
        </label>
      </div>
      <div class="st-grid">
        <div class="card st-card">
          <h3>Secteurs d’activité</h3>
          <p class="muted">Une valeur par ligne. Les doublons sont supprimés à l’enregistrement.</p>
          <textarea id="stSectors" rows="9">${esc((s.sectors || []).join(NL))}</textarea>
        </div>
        <div class="card st-card">
          <h3>Villes</h3>
          <p class="muted">Une valeur par ligne. Les doublons sont supprimés à l’enregistrement.</p>
          <textarea id="stCities" rows="9">${esc((s.cities || []).join(NL))}</textarea>
        </div>
      </div>
      <div class="st-actions"><button type="submit" class="btn btn-primary" id="stSave">Enregistrer</button></div>
    </form>`;

  root.querySelector('#stForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const hours = Number(root.querySelector('#stHours').value);
    if (!Number.isInteger(hours) || hours < 1 || hours > 72) {
      toast('La durée de session doit être un nombre entier entre 1 et 72.', 'error');
      return;
    }
    const btn = root.querySelector('#stSave');
    btn.disabled = true;
    try {
      const r = await adminTools.saveSettings({
        session_hours: hours,
        sectors: lines(root.querySelector('#stSectors').value),
        cities: lines(root.querySelector('#stCities').value),
      });
      root.querySelector('#stHours').value = r.session_hours;
      root.querySelector('#stSectors').value = (r.sectors || []).join(NL);
      root.querySelector('#stCities').value = (r.cities || []).join(NL);
      toast('Paramètres enregistrés');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}
