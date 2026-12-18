// Calendrier partagé : BM (ses rendez-vous), assistante et administrateur (tous).
import { session } from '../api.js';
import { calendarApi } from '../calendar-api.js';
import { esc, toast, confirmDialog } from '../utils.js';
import { openForm, personLabel } from './calendar-form.js';
import { MONTHS, pad, ymd, monthHtml, dayHtml, listHtml, weekHtml, weekRange, weekLabel } from './calendar-html.js';

const now = new Date();
// L'état est conservé quand on quitte puis revient sur la page
const state = { y: now.getFullYear(), m: now.getMonth(), mode: 'month', owner: '', sel: ymd(now) };

export async function renderCalendar(root) {
  const me = session.user || {};
  const staff = me.role === 'admin' || me.role === 'assistante';
  let items = [];
  let people = [];
  let seq = 0;
  if (staff) { try { people = await calendarApi.people(); } catch (e) { people = []; } }

  const ownerFilter = staff
    ? `<select id="calOwner" class="cal-select" aria-label="Filtrer par collaborateur">
        <option value="">Tous les collaborateurs</option>
        ${people.map((p) => `<option value="${p.id}"${String(p.id) === String(state.owner) ? ' selected' : ''}>${esc(personLabel(p))}</option>`).join('')}
      </select>`
    : '';

  root.innerHTML = `
    <div class="cal">
      <div class="cal-bar">
        <div class="cal-nav">
          <button type="button" class="btn btn-ghost btn-sm" data-act="prev" aria-label="Mois précédent">‹</button>
          <h2 class="cal-title" id="calTitle"></h2>
          <button type="button" class="btn btn-ghost btn-sm" data-act="next" aria-label="Mois suivant">›</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="today">Aujourd’hui</button>
        </div>
        <div class="cal-tools">
          ${ownerFilter}
          <div class="cal-switch" role="group" aria-label="Affichage">
            <button type="button" data-mode="month">Mois</button>
            <button type="button" data-mode="week">Semaine</button>
            <button type="button" data-mode="list">Liste</button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-act="new">Nouveau rendez-vous</button>
        </div>
      </div>
      <div class="cal-body" id="calBody">
        <div class="cal-main" id="calMain"></div>
        <aside class="cal-day" id="calDay" aria-live="polite"></aside>
      </div>
    </div>`;

  const $ = (id) => root.querySelector('#' + id);

  function paint() {
    $('calTitle').textContent = state.mode === 'week' ? weekLabel(state.sel) : MONTHS[state.m] + ' ' + state.y;
    root.querySelectorAll('[data-mode]').forEach((b) => {
      const on = b.dataset.mode === state.mode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('calBody').classList.toggle('is-list', state.mode === 'list');
    $('calMain').innerHTML = state.mode === 'month' ? monthHtml(state, items) : state.mode === 'week' ? weekHtml(state, items) : listHtml(items, me);
    const day = $('calDay');
    day.hidden = state.mode === 'list';
    if (state.mode !== 'list') day.innerHTML = dayHtml(items, state.sel, me);
  }

  async function load() {
    const my = ++seq;
    let from, to;
    if (state.mode === 'week') {
      const r = weekRange(state.sel);
      from = r.from; to = r.to;
    } else {
      from = state.y + '-' + pad(state.m + 1) + '-01';
      to = state.y + '-' + pad(state.m + 1) + '-' + pad(new Date(state.y, state.m + 1, 0).getDate());
    }
    let data = [];
    try { data = await calendarApi.list(from, to, state.owner); } catch (err) { toast(err.message, 'error'); }
    if (my !== seq) return;
    items = data;
    paint();
  }

  function goMonth(y, m) {
    state.y = y;
    state.m = m;
    const t = new Date();
    state.sel = t.getFullYear() === y && t.getMonth() === m ? ymd(t) : y + '-' + pad(m + 1) + '-01';
    return load();
  }

  async function onSaved(appt) {
    if (appt) {
      const [y, m] = appt.date.split('-').map(Number);
      state.y = y;
      state.m = m - 1;
      state.sel = appt.date;
      if (state.owner && String(appt.owner_id) !== String(state.owner)) {
        state.owner = '';
        const s = $('calOwner');
        if (s) s.value = '';
      }
    }
    await load();
  }

  async function setStatus(a, status, okMsg) {
    try {
      const r = await calendarApi.update(a.id, { status });
      toast(okMsg);
      if (r.conflicts && r.conflicts.length) {
        toast('Attention : chevauchement avec « ' + r.conflicts[0].title + ' ».', 'error');
      }
    } catch (err) { toast(err.message, 'error'); }
    await load();
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act],[data-day],[data-mode]');
    if (!t || !root.contains(t)) return;
    if (t.dataset.day) {
      state.sel = t.dataset.day;
      const sd = new Date(state.sel + 'T00:00:00');
      state.y = sd.getFullYear();
      state.m = sd.getMonth();
      paint();
      if (window.innerWidth < 900) $('calDay').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (t.dataset.mode) { state.mode = t.dataset.mode; await load(); return; }
    const act = t.dataset.act;
    if (act === 'prev' || act === 'next') {
      if (state.mode === 'week') {
        const d = new Date(state.sel + 'T00:00:00');
        d.setDate(d.getDate() + (act === 'prev' ? -7 : 7));
        state.sel = ymd(d);
        state.y = d.getFullYear();
        state.m = d.getMonth();
        await load();
        return;
      }
      const d = new Date(state.y, state.m + (act === 'prev' ? -1 : 1), 1);
      goMonth(d.getFullYear(), d.getMonth());
      return;
    }
    if (act === 'today') {
      if (state.mode === 'week') {
        const d = new Date();
        state.sel = ymd(d);
        state.y = d.getFullYear();
        state.m = d.getMonth();
        await load();
        return;
      }
      const d = new Date();
      goMonth(d.getFullYear(), d.getMonth());
      return;
    }
    if (act === 'new') { openForm({ date: t.dataset.date || state.sel, people, onSaved }); return; }
    const a = items.find((x) => x.id === Number(t.dataset.id));
    if (!a) return;
    if (act === 'edit') { openForm({ appt: a, people, onSaved }); return; }
    if (act === 'done') { await setStatus(a, 'termine', 'Rendez-vous marqué comme terminé.'); return; }
    if (act === 'restore') { await setStatus(a, 'planifie', 'Rendez-vous rétabli.'); return; }
    if (act === 'cancel') {
      if (await confirmDialog('Annuler ce rendez-vous ? Il restera visible, barré, avec le statut « Annulé ».', 'Oui, annuler')) {
        await setStatus(a, 'annule', 'Rendez-vous annulé.');
      }
      return;
    }
    if (act === 'delete') {
      if (!(await confirmDialog('Supprimer définitivement ce rendez-vous ? Pour le garder dans l’historique, utilisez plutôt « Annuler ».', 'Supprimer'))) return;
      try { await calendarApi.remove(a.id); toast('Rendez-vous supprimé.'); } catch (err) { toast(err.message, 'error'); }
      await load();
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.id === 'calOwner') { state.owner = e.target.value; load(); }
  });

  await load();
}
