// Gabarits HTML du calendrier (aucun accès réseau).
import { esc } from '../utils.js';
import { TYPES } from './calendar-form.js';

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const STATUS = { planifie: 'Planifié', termine: 'Terminé', annule: 'Annulé' };

export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const longDate = (s) => {
  const t = new Date(s + 'T00:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function chip(a) {
  const st = a.status === 'annule' ? ' is-annule' : a.status === 'termine' ? ' is-done' : '';
  return '<span class="cal-chip cal-t-' + esc(a.type) + st + '">' + esc(a.start_time) + ' ' + esc(a.title) + '</span>';
}

export function monthHtml(state, items) {
  const today = ymd(new Date());
  const byDay = {};
  items.forEach((a) => { (byDay[a.date] = byDay[a.date] || []).push(a); });
  const lead = (new Date(state.y, state.m, 1).getDay() + 6) % 7;
  const nb = new Date(state.y, state.m + 1, 0).getDate();
  const total = Math.ceil((lead + nb) / 7) * 7;
  let cells = DAYS.map((d) => '<div class="cal-dow">' + d + '</div>').join('');
  for (let i = 0; i < total; i++) {
    const day = i - lead + 1;
    if (day < 1 || day > nb) { cells += '<div class="cal-cell is-empty"></div>'; continue; }
    const key = state.y + '-' + pad(state.m + 1) + '-' + pad(day);
    const list = byDay[key] || [];
    cells += '<button type="button" class="cal-cell' + (key === today ? ' is-today' : '') +
      (key === state.sel ? ' is-sel' : '') + '" data-day="' + key + '" aria-label="' + day + ' ' +
      MONTHS[state.m] + ', ' + list.length + ' rendez-vous"><span class="cal-num">' + day + '</span>' +
      list.slice(0, 2).map(chip).join('') +
      (list.length > 2 ? '<span class="cal-more">+' + (list.length - 2) + '</span>' : '') +
      (list.length ? '<span class="cal-count">' + list.length + '</span>' : '') + '</button>';
  }
  return '<div class="cal-grid">' + cells + '</div>';
}

export function card(a, me) {
  const prospect = a.prospect_id
    ? (me.role === 'assistante'
      ? esc(a.prospect_name)
      : '<a href="#/prospects/' + a.prospect_id + '">' + esc(a.prospect_name) + '</a>')
    : '';
  const btn = (act, label, cls) => '<button type="button" class="btn ' + (cls || 'btn-ghost') +
    ' btn-sm" data-act="' + act + '" data-id="' + a.id + '">' + label + '</button>';
  const actions = a.is_guest ? [] : [btn('edit', 'Modifier')];
  if (!a.is_guest) actions.push(a.status === 'planifie' ? btn('done', 'Terminé') : btn('restore', 'Rétablir'));
  if (!a.is_guest && a.status !== 'annule') actions.push(btn('cancel', 'Annuler'));
  if (me.role === 'admin') actions.push(btn('delete', 'Supprimer', 'btn-danger'));
  return '<article class="cal-card is-' + esc(a.status) + '">' +
    '<div class="cal-time"><strong>' + esc(a.start_time) + '</strong><span>' + esc(a.end_time) + '</span></div>' +
    '<div class="cal-info">' +
    '<div class="cal-head"><strong class="cal-ttl">' + esc(a.title) + '</strong>' +
    '<span class="cal-st cal-st-' + esc(a.status) + '">' + (STATUS[a.status] || '') + '</span></div>' +
    '<div class="cal-meta">' + esc(TYPES[a.type] || a.type) + ' · ' + esc(a.owner_name) + '</div>' +
    (a.is_guest ? '<div class="cal-meta cal-invited">Invité(e) · responsable : ' + esc(a.owner_name) + '</div>' : '') +
    (a.guests && a.guests.length ? '<div class="cal-meta">Avec : ' + a.guests.map((g) => esc(g.name)).join(', ') + '</div>' : '') +
    (a.location ? '<div class="cal-meta">Lieu : ' + esc(a.location) + '</div>' : '') +
    (prospect ? '<div class="cal-meta">Prospect : ' + prospect + '</div>' : '') +
    (a.notes ? '<p class="cal-notes">' + esc(a.notes) + '</p>' : '') +
    '<div class="cal-actions">' + actions.join('') + '</div></div></article>';
}

export function dayHtml(items, sel, me) {
  const list = items.filter((a) => a.date === sel);
  return '<h3 class="cal-day-title">' + esc(longDate(sel)) + '</h3>' +
    (sel < ymd(new Date()) ? '<p class="cal-past">Jour passé : on ne peut plus y ajouter de rendez-vous.</p>' : '<button type="button" class="btn btn-primary btn-sm" data-act="new" data-date="' + sel + '">Ajouter un rendez-vous</button>') +
    (list.length ? list.map((a) => card(a, me)).join('') : '<p class="cal-empty">Aucun rendez-vous ce jour.</p>');
}

export function listHtml(items, me) {
  if (!items.length) return '<p class="cal-empty">Aucun rendez-vous ce mois-ci.</p>';
  let out = '';
  let last = '';
  items.forEach((a) => {
    if (a.date !== last) { last = a.date; out += '<h3 class="cal-day-title">' + esc(longDate(a.date)) + '</h3>'; }
    out += card(a, me);
  });
  return '<div class="cal-list">' + out + '</div>';
}

export function weekRange(sel) {
  const d = new Date(sel + 'T00:00:00');
  const dow = (d.getDay() + 6) % 7;
  const mon = new Date(d);
  mon.setDate(d.getDate() - dow);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const x = new Date(mon);
    x.setDate(mon.getDate() + i);
    days.push(ymd(x));
  }
  return { from: days[0], to: days[6], days };
}

export function weekLabel(sel) {
  const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const r = weekRange(sel);
  const a = r.from.split('-').map(Number);
  const b = r.to.split('-').map(Number);
  const mA = SHORT[a[1] - 1];
  const mB = SHORT[b[1] - 1];
  if (a[0] === b[0] && a[1] === b[1]) return 'Du ' + a[2] + ' au ' + b[2] + ' ' + mA + ' ' + a[0];
  if (a[0] === b[0]) return 'Du ' + a[2] + ' ' + mA + ' au ' + b[2] + ' ' + mB + ' ' + a[0];
  return 'Du ' + a[2] + ' ' + mA + ' ' + a[0] + ' au ' + b[2] + ' ' + mB + ' ' + b[0];
}

export function weekHtml(state, items) {
  const r = weekRange(state.sel);
  const today = ymd(new Date());
  const byDay = {};
  items.forEach((a) => { (byDay[a.date] = byDay[a.date] || []).push(a); });
  const cols = r.days.map((d) => {
    const dt = new Date(d + 'T00:00:00');
    const dow = DAYS[(dt.getDay() + 6) % 7];
    const list = byDay[d] || [];
    return '<div class="cal-w-col' + (d === today ? ' is-today' : '') + (d === state.sel ? ' is-sel' : '') + '">' +
      '<div class="cal-w-head"><span>' + dow + '</span><strong>' + dt.getDate() + '</strong></div>' +
      '<button type="button" class="cal-w-body" data-day="' + d + '" aria-label="' + dt.getDate() + ' ' + MONTHS[dt.getMonth()] + ', ' + list.length + ' rendez-vous">' +
        (list.length ? list.map(chip).join('') : '<span class="cal-w-empty">—</span>') +
      '</button>' +
    '</div>';
  }).join('');
  return '<div class="cal-w">' + cols + '</div>';
}
