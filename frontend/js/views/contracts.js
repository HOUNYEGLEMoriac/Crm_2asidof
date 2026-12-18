import { contractsApi } from '../contracts-api.js';
import { clientsApi } from '../clients-api.js';
import { session } from '../api.js';
import { esc, icon, toast, confirmDialog, debounce } from '../utils.js';
const ST = { brouillon: 'Brouillon', actif: 'Actif', echu: 'Échu', termine: 'Terminé', resilie: 'Résilié', annule: 'Annulé' };
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const pill = (s) => '<span class="ct-pill ct-' + esc(s) + '">' + esc(ST[s] || s) + '</span>';
const fr = (d) => String(d || '').split('-').reverse().join('/');
const crumb = (label) => '<nav class="cl-crumb" aria-label="Fil d’Ariane"><a href="#/contracts">Contrats</a><span aria-hidden="true">›</span><span>' + esc(label) + '</span></nav>';
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const plusYear = (iso) => { const d = new Date(iso + 'T00:00:00'); d.setFullYear(d.getFullYear() + 1); d.setDate(d.getDate() - 1); return isoDate(d); };

/* ---------- Liste ---------- */
export async function renderContractList(root) {
  let status = '';
  let q = '';
  root.innerHTML =
    '<div class="cl-bar">' +
      '<input id="ctQ" type="search" class="cl-q" placeholder="Rechercher un contrat (numéro, client, objet, devis)…" aria-label="Rechercher un contrat">' +
      '<select id="ctSt" class="cl-st" aria-label="Statut"><option value="">Tous les statuts</option>' +
        Object.keys(ST).map((k) => '<option value="' + k + '">' + ST[k] + '</option>').join('') + '</select>' +
      '<a class="btn btn-primary" href="#/contracts/new">' + icon('plus') + ' Nouveau contrat</a>' +
    '</div>' +
    '<section class="card cl-card"><div id="ctBody"><div class="loader">Chargement…</div></div></section>';
  const body = root.querySelector('#ctBody');
  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const rows = await contractsApi.list(status, q);
      if (my !== seq) return;
      body.innerHTML = rows.length
        ? '<div class="cl-wrap"><table class="cl-table"><thead><tr><th>Numéro</th><th>Client</th><th>Objet</th><th>Période</th><th>Devis</th><th class="ct-r">Montant TTC</th><th>Statut</th></tr></thead><tbody>' +
          rows.map((r) => '<tr><td><a class="cl-name" href="#/contracts/' + r.id + '">' + esc(r.number) + '</a></td><td>' + esc(r.client_name) + '</td><td>' + esc(r.subject || '—') +
            '</td><td class="ct-period">' + esc(fr(r.start_date)) + ' → ' + esc(fr(r.end_date)) + '</td><td>' + (r.quote_id ? '<a href="#/quotes/' + r.quote_id + '">' + esc(r.quote_number) + '</a>' : '—') +
            '</td><td class="ct-r">' + esc(money(r.amount)) + '</td><td>' + pill(r.display_status) + '</td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="muted cl-empty">' + (q || status ? 'Aucun contrat ne correspond à la recherche.' : 'Aucun contrat pour le moment.') + '</p>';
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  root.querySelector('#ctQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#ctSt').addEventListener('change', (e) => { status = e.target.value; load(); });
  load();
}

/* ---------- Impression (iframe, comme les devis) ---------- */
function printContract(d) {
  const c = d.company || {};
  const cl = d.client || {};
  const mention = d.status === 'annule' || d.status === 'resilie'
    ? '<div class="cancel">CONTRAT ' + (d.status === 'annule' ? 'ANNULÉ' : 'RÉSILIÉ') + ' — ' + esc(d.end_reason) + '</div>'
    : d.status === 'brouillon' ? '<div class="cancel">Document provisoire (brouillon), non signé.</div>' : '';
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(d.number) + '</title><style>' +
    'body{font-family:Arial,sans-serif;font-size:12px;color:#0A1008;margin:24px}h1{font-size:22px;margin:0 0 4px;color:#157A00}h2{font-size:14px;margin:20px 0 6px}' +
    '.top{display:flex;justify-content:space-between;gap:24px;margin-bottom:22px}.box{line-height:1.5}' +
    'table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}th{background:#e9f7e4;width:30%}' +
    '.clauses{white-space:pre-wrap;line-height:1.55}.cancel{color:#A12222;font-weight:bold;margin-top:14px}' +
    '.sign{display:flex;gap:40px;margin-top:40px}.sign div{flex:1;border-top:1px solid #0A1008;padding-top:6px;min-height:90px}</style></head><body>' +
    '<div class="top"><div class="box"><strong style="font-size:15px">' + esc(c.name) + '</strong><br>' + esc(c.address) + '<br>Tél. ' + esc(c.phone) + ' — ' + esc(c.email) +
    '<br>IFU : ' + esc(c.ifu) + ' — RCCM : ' + esc(c.rccm) + '</div>' +
    '<div class="box" style="text-align:right"><h1>CONTRAT ' + esc(d.number) + '</h1>Établi le ' + esc(fr(String(d.created_at || '').slice(0, 10))) + (d.quote_number ? '<br>Réf. devis ' + esc(d.quote_number) : '') + '</div></div>' +
    '<h2>Entre les parties</h2><div class="box"><strong>Le prestataire :</strong> ' + esc(c.name) + '<br><strong>Le client :</strong> ' + esc(cl.name) +
    (cl.contact_name ? ', représenté par ' + esc(cl.contact_name) : '') + (cl.address ? '<br>' + esc(cl.address) : '') + (cl.city ? ', ' + esc(cl.city) : '') + (cl.ifu ? '<br>IFU : ' + esc(cl.ifu) : '') + '</div>' +
    '<h2>Objet et conditions</h2><table><tr><th>Objet</th><td>' + esc(d.subject) + '</td></tr><tr><th>Date de début</th><td>' + esc(fr(d.start_date)) +
    '</td></tr><tr><th>Date de fin</th><td>' + esc(fr(d.end_date)) + '</td></tr><tr><th>Montant TTC</th><td><strong>' + esc(money(d.amount)) + '</strong></td></tr></table>' +
    (d.clauses ? '<h2>Clauses</h2><div class="clauses">' + esc(d.clauses) + '</div>' : '') + mention +
    '<div class="sign"><div>Pour le prestataire<br>(nom, date, signature)</div><div>Pour le client<br>« Lu et approuvé » (nom, date, signature)</div></div>' +
    '</body></html>';
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const w = f.contentWindow.document;
  w.open();
  w.write(html);
  w.close();
  setTimeout(() => {
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 1000);
  }, 300);
}

/* ---------- Fiche ---------- */
export async function renderContractDetail(root, params) {
  const id = params[0];
  const me = session.user || {};
  let d = await contractsApi.get(id);
  let busy = false;
  let reasonMode = null;
  function draw() {
    const ds = d.display_status;
    const live = ds === 'actif' || ds === 'echu';
    const btn = [];
    if (ds === 'brouillon' || live) btn.push('<a class="btn btn-ghost" href="#/contracts/' + d.id + '/edit">' + icon('edit') + ' Modifier</a>');
    if (ds === 'brouillon') btn.push('<button type="button" class="btn btn-primary" data-st="actif">Activer le contrat</button>');
    if (live) btn.push('<button type="button" class="btn btn-primary" data-st="termine">Marquer comme terminé</button>');
    if (live) btn.push('<button type="button" class="btn btn-ghost" data-reason-open="resilie">Résilier</button>');
    if (ds === 'brouillon') btn.push('<button type="button" class="btn btn-ghost" data-reason-open="annule">Annuler le contrat</button>');
    btn.push('<button type="button" class="btn btn-ghost" data-print>Imprimer / PDF</button>');
    if (me.role === 'admin' && ds === 'brouillon') btn.push('<button type="button" class="btn btn-danger" data-del>Supprimer le brouillon</button>');
    let banner = '';
    if (ds === 'echu') banner = '<div class="cl-banner">La date de fin (' + esc(fr(d.end_date)) + ') est dépassée. Marquez le contrat comme terminé ou résiliez-le.</div>';
    else if (ds === 'annule') banner = '<div class="cl-banner">Contrat annulé. Motif : ' + esc(d.end_reason) + '</div>';
    else if (ds === 'resilie') banner = '<div class="cl-banner">Contrat résilié. Motif : ' + esc(d.end_reason) + '</div>';
    const word = reasonMode === 'annule' ? 'l’annulation' : 'la résiliation';
    const reasonBox = reasonMode
      ? '<section class="card cl-box ct-reason"><h3>' + (reasonMode === 'annule' ? 'Annuler ce contrat' : 'Résilier ce contrat') + '</h3><div class="field"><label for="ctReason">Motif de ' + word + ' *</label><textarea id="ctReason" rows="3" maxlength="300"></textarea></div>' +
        '<div class="form-actions"><button type="button" class="btn btn-danger" data-reason-go>Confirmer</button><button type="button" class="btn btn-ghost" data-reason-close>Retour</button></div></section>'
      : '';
    root.innerHTML =
      crumb(d.number) + banner +
      '<section class="card cl-head"><div><h2 class="cl-title">Contrat ' + esc(d.number) + '</h2><div class="cl-pills">' + pill(ds) + '</div></div><div class="cl-btns">' + btn.join('') + '</div></section>' +
      reasonBox +
      '<div class="cl-grid">' +
        '<section class="card cl-box"><h3>Informations</h3><dl class="cl-dl">' +
          '<div><dt>Client</dt><dd><a href="#/clients/' + d.client_id + '">' + esc(d.client.name) + '</a>' + (d.client.status === 'archive' ? ' <span class="cl-pill cl-warn">Archivé</span>' : '') + '</dd></div>' +
          '<div><dt>Devis lié</dt><dd>' + (d.quote_id ? '<a href="#/quotes/' + d.quote_id + '">' + esc(d.quote_number) + '</a>' : '<span class="muted">—</span>') + '</dd></div>' +
          '<div><dt>Objet</dt><dd>' + esc(d.subject) + '</dd></div>' +
          '<div><dt>Créé par</dt><dd>' + esc(d.created_by_name || '—') + '</dd></div>' +
        '</dl></section>' +
        '<section class="card cl-box"><h3>Durée et montant</h3><dl class="cl-dl">' +
          '<div><dt>Début</dt><dd>' + esc(fr(d.start_date)) + '</dd></div>' +
          '<div><dt>Fin</dt><dd>' + esc(fr(d.end_date)) + '</dd></div>' +
          '<div><dt>Montant TTC</dt><dd><strong>' + esc(money(d.amount)) + '</strong></dd></div>' +
        '</dl></section>' +
      '</div>' +
      '<section class="card cl-box" style="margin-top:16px"><h3>Clauses</h3>' + (d.clauses ? '<p class="ct-clauses">' + esc(d.clauses) + '</p>' : '<p class="muted" style="margin:0">Aucune clause saisie.</p>') + '</section>';
  }
  draw();
  async function run(fn, msg) {
    if (busy) return;
    busy = true;
    try {
      d = await fn();
      reasonMode = null;
      draw();
      if (msg) toast(msg);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-print]')) { printContract(d); return; }
    const ro = e.target.closest('[data-reason-open]');
    if (ro) { reasonMode = ro.dataset.reasonOpen; draw(); const t = root.querySelector('#ctReason'); if (t) t.focus(); return; }
    if (e.target.closest('[data-reason-close]')) { reasonMode = null; draw(); return; }
    if (e.target.closest('[data-reason-go]')) {
      const reason = root.querySelector('#ctReason').value.trim();
      if (!reason) { toast('Indiquez le motif.', 'error'); return; }
      const mode = reasonMode;
      run(() => contractsApi.setStatus(id, mode, reason), mode === 'annule' ? 'Contrat annulé' : 'Contrat résilié');
      return;
    }
    const st = e.target.closest('[data-st]');
    if (st) {
      const to = st.dataset.st;
      const ask = {
        actif: 'Activer ce contrat ? Le client ne pourra plus être changé.',
        termine: 'Marquer ce contrat comme terminé ? Il ne pourra plus être modifié.',
      }[to];
      if (!(await confirmDialog(ask, 'Confirmer'))) return;
      run(() => contractsApi.setStatus(id, to), { actif: 'Contrat activé', termine: 'Contrat terminé' }[to]);
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog('Supprimer définitivement le brouillon ' + d.number + ' ? Son numéro ne sera pas réutilisé.', 'Supprimer'))) return;
      if (busy) return;
      busy = true;
      try {
        await contractsApi.remove(id);
        toast('Brouillon supprimé');
        location.hash = '#/contracts';
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
    }
  });
}

/* ---------- Formulaire (création manuelle et modification) ---------- */
export async function renderContractForm(root, params, query) {
  const id = params && params[0];
  let cur = null;
  if (id) cur = await contractsApi.get(id);
  if (cur && !['brouillon', 'actif'].includes(cur.status)) {
    root.innerHTML = crumb(cur.number) + '<div class="alert alert-error">Ce contrat ne peut plus être modifié.</div>';
    return;
  }
  const clients = await clientsApi.list('actif', '');
  if (cur && !clients.some((c) => c.id === cur.client_id)) clients.push({ id: cur.client_id, name: cur.client.name + ' (archivé)' });
  const pre = query && query.get('client') ? Number(query.get('client')) : 0;
  const selId = cur ? cur.client_id : pre;
  const locked = !!(cur && (cur.status === 'actif' || cur.quote_id));
  const start = cur ? cur.start_date : isoDate(new Date());
  const end = cur ? cur.end_date : plusYear(start);
  let hint = '';
  if (cur && cur.quote_id) hint = '<p class="muted field-full">Contrat lié au devis ' + esc(cur.quote_number) + ' : le client est celui du devis et ne peut pas être changé.</p>';
  else if (cur && cur.status === 'actif') hint = '<p class="muted field-full">Contrat actif : le client ne peut plus être changé.</p>';
  if (cur && cur.status === 'actif') hint += '<p class="muted field-full">Modifier le montant n’affecte pas les factures déjà émises. L’ancienne et la nouvelle valeur sont inscrites au journal.</p>';
  root.innerHTML =
    crumb(cur ? cur.number : 'Nouveau contrat') +
    '<form id="ctForm" class="card cl-form" novalidate>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="c_client">Client *</label><select id="c_client"' + (locked ? ' disabled' : '') + '><option value="">— Choisir un client —</option>' +
          clients.map((c) => '<option value="' + c.id + '"' + (c.id === selId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>' +
        '<div class="field"><label for="c_subject">Objet *</label><input id="c_subject" maxlength="200" value="' + esc(cur ? cur.subject : '') + '"></div>' +
        '<div class="field"><label for="c_start">Date de début *</label><input id="c_start" type="date" value="' + esc(start) + '"></div>' +
        '<div class="field"><label for="c_end">Date de fin *</label><input id="c_end" type="date" min="' + esc(start) + '" value="' + esc(end) + '"></div>' +
        '<div class="field"><label for="c_amount">Montant TTC (FCFA) *</label><input id="c_amount" type="number" min="0" step="1" value="' + esc(cur ? cur.amount : '') + '"></div>' +
        hint +
      '</div>' +
      (clients.length ? '' : '<p class="muted">Aucun client actif. <a href="#/clients/new">Créez d’abord un client</a>.</p>') +
      '<div class="field field-full" style="margin-top:16px"><label for="c_clauses">Clauses (texte libre)</label><textarea id="c_clauses" rows="10" maxlength="10000">' + esc(cur ? cur.clauses : '') + '</textarea></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">' + (cur ? 'Enregistrer' : 'Créer le contrat') + '</button>' +
      '<a class="btn btn-ghost" href="#/contracts' + (cur ? '/' + cur.id : '') + '">Annuler</a></div>' +
    '</form>';
  const form = root.querySelector('#ctForm');
  const startEl = root.querySelector('#c_start');
  const endEl = root.querySelector('#c_end');
  const syncEndMin = () => {
    const v = startEl.value;
    if (v) {
      endEl.min = v;
      if (endEl.value && endEl.value < v) endEl.value = v;
    } else {
      endEl.removeAttribute('min');
    }
  };
  startEl.addEventListener('change', syncEndMin);
  endEl.addEventListener('change', () => {
    if (startEl.value && endEl.value && endEl.value < startEl.value) {
      endEl.value = startEl.value;
      toast('La date de fin ne peut pas précéder la date de début.', 'error');
    }
  });
  syncEndMin();
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const startVal = root.querySelector('#c_start').value;
    const endVal = root.querySelector('#c_end').value;
    if (endVal < startVal) { toast('La date de fin ne peut pas précéder la date de début.', 'error'); return; }
    const amount = root.querySelector('#c_amount').value;
    if (amount === '') { toast('Indiquez le montant.', 'error'); return; }
    const body = {
      client_id: locked ? cur.client_id : root.querySelector('#c_client').value,
      subject: root.querySelector('#c_subject').value,
      start_date: root.querySelector('#c_start').value,
      end_date: root.querySelector('#c_end').value,
      amount: Number(amount),
      clauses: root.querySelector('#c_clauses').value,
    };
    busy = true;
    const b = form.querySelector('[type="submit"]');
    b.disabled = true;
    try {
      const r = cur ? await contractsApi.update(cur.id, body) : await contractsApi.create(body);
      toast(cur ? 'Contrat modifié' : 'Contrat créé : ' + r.number);
      location.hash = '#/contracts/' + r.id;
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
      busy = false;
    }
  });
}
