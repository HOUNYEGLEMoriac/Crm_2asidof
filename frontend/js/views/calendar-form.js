// Formulaire de rendez-vous (création / modification) dans une boîte de dialogue.
import { session } from '../api.js';
import { calendarApi } from '../calendar-api.js';
import { esc, toast } from '../utils.js';

export const TYPES = { client: 'Client', prospection: 'Prospection', appel: 'Appel', interne: 'Interne' };
const ROLE_TAG = { admin: ' (administrateur)', assistante: ' (assistante)', bm: '' };
export const personLabel = (p) => p.name + (ROLE_TAG[p.role] || '');

const pad = (n) => String(n).padStart(2, '0');
const LAST = 23 * 60 + 55;
const tot = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
const hhmm = (n) => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
function dayStr(add) {
  const n = new Date();
  n.setDate(n.getDate() + add);
  return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate());
}
function nowMin() { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
function isPast(d, n) {
  if (!d) return false;
  const t = dayStr(0);
  if (d < t) return true;
  return d === t && n < nowMin();
}
function defaultSlot(date) {
  let d = !date || date < dayStr(0) ? dayStr(0) : date;
  let s = 9 * 60;
  if (isPast(d, s)) {
    const n = (Math.floor(nowMin() / 60) + 1) * 60;
    if (n <= LAST - 5) s = n; else { d = dayStr(1); s = 9 * 60; }
  }
  return { date: d, start_time: hhmm(s), end_time: hhmm(Math.min(s + 60, LAST)) };
}
function normalize(hid, allowed) {
  let cur = tot(hid.value);
  if (!allowed(cur)) {
    for (let n = 0; n <= LAST; n += 5) { if (allowed(n)) { cur = n; break; } }
  }
  hid.value = hhmm(cur);
}
function showVal(box, hid) { box.value = hid.value.slice(0, 2) + ' : ' + hid.value.slice(3, 5); }
function closePanels(root) { root.querySelectorAll('.cal-tpanel').forEach((p) => p.remove()); }
function openPicker(root, box, hid, allowed, after) {
  const wrap = box.parentNode;
  const was = !!wrap.querySelector('.cal-tpanel');
  closePanels(root);
  if (was) return;
  const cur0 = tot(hid.value);
  let h = Math.floor(cur0 / 60);
  let m = cur0 % 60;
  const panel = document.createElement('div');
  panel.className = 'cal-tpanel';
  const draw = (first) => {
    const old = [].map.call(panel.querySelectorAll('.cal-tcol'), (c) => c.scrollTop);
    let hs = '';
    for (let i = 0; i < 24; i++) {
      let any = i === Math.floor(cur0 / 60) && allowed(cur0);
      for (let j = 0; j < 60 && !any; j += 5) { if (allowed(i * 60 + j)) any = true; }
      hs += '<button type="button" data-h="' + i + '" class="cal-topt' + (i === h ? ' is-on' : '') + '"' + (any ? '' : ' disabled') + '>' + pad(i) + '</button>';
    }
    const mins = [];
    for (let j = 0; j < 60; j += 5) mins.push(j);
    if (mins.indexOf(m) < 0) { mins.push(m); mins.sort((x, y) => x - y); }
    let ms = '';
    mins.forEach((j) => {
      ms += '<button type="button" data-m="' + j + '" class="cal-topt' + (j === m ? ' is-on' : '') + '"' + (allowed(h * 60 + j) ? '' : ' disabled') + '>' + pad(j) + '</button>';
    });
    panel.innerHTML = '<div class="cal-tcol">' + hs + '</div><div class="cal-tcol">' + ms + '</div>';
    panel.querySelectorAll('.cal-tcol').forEach((c, k) => {
      if (first) { const on = c.querySelector('.is-on'); c.scrollTop = on ? Math.max(0, on.offsetTop - 70) : 0; }
      else c.scrollTop = old[k] || 0;
    });
  };
  panel.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.h !== undefined) {
      h = Number(b.dataset.h);
      if (!allowed(h * 60 + m)) {
        for (let j = 0; j < 60; j += 5) { if (allowed(h * 60 + j)) { m = j; break; } }
      }
    } else m = Number(b.dataset.m);
    hid.value = hhmm(h * 60 + m);
    after();
    if (b.dataset.m !== undefined) closePanels(root); else draw(false);
  });
  wrap.appendChild(panel);
  draw(true);
}
function plusHour(t) {
  const h = Number(t.slice(0, 2));
  return h >= 23 ? '23:59' : pad(h + 1) + ':' + t.slice(3, 5);
}

export function openForm({ appt, date, people, onSaved }) {
  const me = session.user || {};
  const staff = me.role === 'admin' || me.role === 'assistante';
  const canLink = me.role !== 'assistante';
  const isEdit = !!appt;
  const a = appt || {
    id: null, title: '', type: 'client', ...defaultSlot(date),
    location: '', notes: '', owner_id: me.id, prospect_id: null,
  };
  const typeOpts = Object.keys(TYPES).map((k) =>
    '<option value="' + k + '"' + (a.type === k ? ' selected' : '') + '>' + TYPES[k] + '</option>').join('');
  const ownerOpts = staff ? people.map((p) =>
    '<option value="' + p.id + '"' + (p.id === a.owner_id ? ' selected' : '') + '>' + esc(personLabel(p)) + '</option>').join('') : '';

  const dlg = document.createElement('dialog');
  dlg.className = 'dialog cal-dialog';
  dlg.innerHTML = `
    <form class="cal-form" novalidate>
      <h2 class="cal-form-title">${isEdit ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous'}</h2>
      <div class="cal-err" role="alert" hidden></div>
      <div class="cal-fgrid">
        <div class="field cal-full"><label for="cfTitle">Titre *</label>
          <input id="cfTitle" name="title" maxlength="150" required value="${esc(a.title)}"></div>
        <div class="field"><label for="cfType">Type *</label>
          <select id="cfType" name="type">${typeOpts}</select></div>
        <div class="field"><label for="cfDate">Date *</label>
          <input id="cfDate" name="date" type="date" required min="${dayStr(0)}" value="${esc(a.date)}"></div>
        <div class="field"><label for="cfStartB">Début *</label>
          <input id="cfStart" name="start_time" type="hidden" value="${esc(a.start_time)}"><div class="cal-tw"><input type="text" readonly class="cal-tbtn" id="cfStartB" aria-label="Heure de début" autocomplete="off"><svg class="cal-tclock" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div></div>
        <div class="field"><label for="cfEndB">Fin *</label>
          <input id="cfEnd" name="end_time" type="hidden" value="${esc(a.end_time)}"><div class="cal-tw"><input type="text" readonly class="cal-tbtn" id="cfEndB" aria-label="Heure de fin" autocomplete="off"><svg class="cal-tclock" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div></div>
        ${staff ? `<div class="field cal-full"><label for="cfOwner">Collaborateur concerné *</label>
          <select id="cfOwner" name="owner_id">${ownerOpts}</select></div>` : ''}
        ${staff ? `<div class="field cal-full"><label>Autres personnes concernées (facultatif)</label>
          <div class="cal-guests" id="cfGuests"></div></div>` : ''}
        ${canLink ? `<div class="field cal-full"><label for="cfProspect">Fiche prospect liée (facultatif)</label>
          <select id="cfProspect" name="prospect_id"><option value="">Aucune</option></select></div>` : ''}
        <div class="field cal-full"><label for="cfLoc">Lieu</label>
          <input id="cfLoc" name="location" maxlength="200" value="${esc(a.location)}"></div>
        <div class="field cal-full"><label for="cfNotes">Notes</label>
          <textarea id="cfNotes" name="notes" rows="3" maxlength="2000">${esc(a.notes)}</textarea></div>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button type="submit" class="btn btn-primary">Enregistrer</button>
      </div>
    </form>`;

  const form = dlg.querySelector('form');
  const errBox = dlg.querySelector('.cal-err');
  const showErr = (m) => { errBox.textContent = m; errBox.hidden = !m; };

  // Fiches liables : celles du responsable choisi (administrateur) ou les siennes (BM)
  const sel = dlg.querySelector('#cfProspect');
  async function loadProspects(ownerId, current) {
    if (!sel) return;
    let list = [];
    try { list = await calendarApi.prospects(me.role === 'admin' ? ownerId : ''); } catch (e) { list = []; }
    let html = '<option value="">Aucune</option>' +
      list.map((p) => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('');
    if (current && !list.some((p) => String(p.id) === String(current)) && a.prospect_id && appt) {
      html += '<option value="' + a.prospect_id + '">' + esc(appt.prospect_name || 'Fiche liée') + '</option>';
    }
    sel.innerHTML = html;
    sel.value = current ? String(current) : '';
  }
  const ownerSel = dlg.querySelector('#cfOwner');
const guestBox = dlg.querySelector('#cfGuests');
const picked = new Set((a.guests || []).map((g) => g.id));
function drawGuests() {
  if (!guestBox) return;
  const oid = ownerSel ? Number(ownerSel.value) : me.id;
  picked.delete(oid);
  const rows = people.filter((p) => p.id !== oid).map((p) =>
    '<label class="cal-guest"><input type="checkbox" value="' + p.id + '"' + (picked.has(p.id) ? ' checked' : '') + '> ' + esc(personLabel(p)) + '</label>');
  guestBox.innerHTML = rows.length ? rows.join('') : '<span class="cal-meta">Aucun autre collaborateur.</span>';
}
if (guestBox) {
  guestBox.addEventListener('change', (ev) => {
    const c = ev.target;
    if (c.type !== 'checkbox') return;
    if (c.checked) picked.add(Number(c.value)); else picked.delete(Number(c.value));
  });
  if (ownerSel) ownerSel.addEventListener('change', drawGuests);
  drawGuests();
}
  loadProspects(ownerSel ? Number(ownerSel.value) : me.id, a.prospect_id);
  if (ownerSel) ownerSel.addEventListener('change', () => loadProspects(Number(ownerSel.value), ''));

  const start = dlg.querySelector('#cfStart');
  const end = dlg.querySelector('#cfEnd');
  const dateEl = dlg.querySelector('#cfDate');
const bS = dlg.querySelector('#cfStartB');
const bE = dlg.querySelector('#cfEndB');
const okStart = (n) => n <= LAST - 5 && (!isPast(dateEl.value, n) ||
  (isEdit && dateEl.value === a.date && n === tot(a.start_time)));
const okEnd = (n) => n <= LAST && n > tot(start.value);
function refresh() {
  normalize(start, okStart);
  if (tot(end.value) <= tot(start.value)) end.value = hhmm(Math.min(tot(start.value) + 60, LAST));
  normalize(end, okEnd);
  showVal(bS, start);
  showVal(bE, end);
}
const bind = (box, hid, ok) => {
  box.addEventListener('click', () => openPicker(dlg, box, hid, ok, refresh));
  box.addEventListener('keydown', (ev) => {
    if (ev.key === ' ' || ev.key === 'ArrowDown') { ev.preventDefault(); openPicker(dlg, box, hid, ok, refresh); }
  });
};
bind(bS, start, okStart);
bind(bE, end, okEnd);
dlg.addEventListener('click', (ev) => { if (!ev.target.closest('.cal-tw')) closePanels(dlg); });
dlg.addEventListener('cancel', (ev) => { if (dlg.querySelector('.cal-tpanel')) { ev.preventDefault(); closePanels(dlg); } });
dateEl.addEventListener('change', () => {
  closePanels(dlg);
  const v = dateEl.value;
  if (v && v < dayStr(0) && !(isEdit && v === a.date)) {
    dateEl.value = isEdit && a.date >= dayStr(0) ? a.date : dayStr(0);
    showErr('Les dates passées ne peuvent pas être choisies.');
  } else showErr('');
  refresh();
});
refresh();

  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr('');
    const f = new FormData(form);
const d1 = f.get('date');
const s1 = f.get('start_time');
if (!(isEdit && d1 === a.date && s1 === a.start_time) && isPast(d1, tot(s1))) {
  showErr(d1 < dayStr(0) ? 'La date choisie est déjà passée.' : "L'heure de début est déjà passée.");
  errBox.scrollIntoView({ block: 'nearest' });
  return;
}
    const body = {
      title: f.get('title'), type: f.get('type'), date: f.get('date'),
      start_time: f.get('start_time'), end_time: f.get('end_time'),
      location: f.get('location'), notes: f.get('notes'),
    };
    if (staff) body.owner_id = Number(f.get('owner_id'));
      if (staff) body.guest_ids = Array.from(picked);
    if (canLink) body.prospect_id = f.get('prospect_id') || null;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const r = isEdit ? await calendarApi.update(a.id, body) : await calendarApi.create(body);
      dlg.close();
      toast(isEdit ? 'Rendez-vous modifié.' : 'Rendez-vous créé.');
      if (r.conflicts && r.conflicts.length) {
        toast('Attention : chevauchement avec ' + r.conflicts.map((c) =>
          (c.person ? c.person + ' : ' : '') + '« ' + c.title + ' » (' + c.start_time + '-' + c.end_time + ')').join(', '), 'error');
      }
      onSaved(r.appointment);
    } catch (err) {
      showErr(err.message);
      btn.disabled = false;
    }
  });

  document.body.appendChild(dlg);
  dlg.showModal();
  dlg.querySelector('#cfTitle').focus();
}
