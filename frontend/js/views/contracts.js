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
  const isAdmin = (session.user || {}).role === 'admin';
  let rows = [];
  let selected = new Set();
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
  function updateBulk() {
    if (!isAdmin) return;
    const bar = body.querySelector('#ctBulk');
    const cnt = body.querySelector('#ctBulkCount');
    if (bar) bar.hidden = selected.size === 0;
    if (cnt) cnt.textContent = selected.size + ' sélectionné(s)';
    const sa = body.querySelector('#ctSelAll');
    if (sa && rows.length) {
      sa.checked = selected.size === rows.length;
      sa.indeterminate = selected.size > 0 && selected.size < rows.length;
    }
  }
  async function load() {
    const my = ++seq;
    try {
      const list = await contractsApi.list(status, q);
      if (my !== seq) return;
      rows = Array.isArray(list) ? list : [];
      selected = new Set();
      const bulk = isAdmin
        ? '<div class="cl-bulk" id="ctBulk" hidden><strong id="ctBulkCount">0 sélectionné(s)</strong>' +
          '<button type="button" class="btn btn-danger btn-sm" id="ctBulkDel">Supprimer la sélection</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="ctBulkClear">Tout désélectionner</button></div>'
        : '';
      const checkHead = isAdmin ? '<th class="cl-checkcol"><input type="checkbox" id="ctSelAll" class="cl-sel" aria-label="Tout sélectionner"></th>' : '';
      body.innerHTML = rows.length
        ? bulk + '<div class="cl-wrap"><table class="cl-table"><thead><tr>' + checkHead + '<th>Numéro</th><th>Client</th><th>Objet</th><th>Période</th><th>Devis</th><th class="ct-r">Montant TTC</th><th>Statut</th></tr></thead><tbody>' +
          rows.map((r) => '<tr>' + (isAdmin ? '<td class="cl-checkcol"><input type="checkbox" class="cl-sel ct-sel" value="' + r.id + '" aria-label="Sélectionner ' + esc(r.number) + '"></td>' : '') +
            '<td><a class="cl-name" href="#/contracts/' + r.id + '">' + esc(r.number) + '</a></td><td>' + esc(r.client_name) + '</td><td>' + esc(r.subject || '—') +
            '</td><td class="ct-period">' + esc(fr(r.start_date)) + ' → ' + esc(fr(r.end_date)) + '</td><td>' + (r.quote_id ? '<a href="#/quotes/' + r.quote_id + '">' + esc(r.quote_number) + '</a>' : '—') +
            '</td><td class="ct-r">' + esc(money(r.amount)) + '</td><td>' + pill(r.display_status) + '</td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="muted cl-empty">' + (q || status ? 'Aucun contrat ne correspond à la recherche.' : 'Aucun contrat pour le moment.') + '</p>';
      updateBulk();
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  if (isAdmin) {
    body.addEventListener('change', (e) => {
      if (e.target.id === 'ctSelAll') {
        const on = e.target.checked;
        body.querySelectorAll('.ct-sel').forEach((cb) => { cb.checked = on; });
        selected = new Set(on ? rows.map((r) => r.id) : []);
        updateBulk();
      } else if (e.target.classList.contains('ct-sel')) {
        const id = Number(e.target.value);
        if (e.target.checked) selected.add(id); else selected.delete(id);
        updateBulk();
      }
    });
    body.addEventListener('click', async (e) => {
      if (e.target.closest('#ctBulkClear')) {
        selected.clear();
        body.querySelectorAll('.ct-sel').forEach((cb) => { cb.checked = false; });
        updateBulk();
        return;
      }
      if (e.target.closest('#ctBulkDel')) {
        if (!selected.size) return;
        if (!(await confirmDialog('Supprimer les ' + selected.size + ' contrats sélectionnés ? Seuls les brouillons et contrats annulés seront supprimés ; les contrats actifs, terminés ou résiliés seront ignorés.', 'Supprimer'))) return;
        try {
          const r = await contractsApi.bulkDelete(Array.from(selected));
          if (r.skipped) toast(r.deleted + ' supprimé(s), ' + r.skipped + ' ignoré(s) (statut non brouillon)', 'error');
          else toast(r.deleted + ' contrat(s) supprimé(s)');
          await load();
        } catch (err) { toast(err.message, 'error'); }
      }
    });
  }
  root.querySelector('#ctQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#ctSt').addEventListener('change', (e) => { status = e.target.value; load(); });
  load();
}

/* ---------- Impression (iframe, comme les devis) ---------- */
function printContract(d) {
  const c = d.company || {};
  const cl = d.client || {};
  const origin = location.origin;
  const logoUrl = origin + '/img/logo.png';
  const cName = c.name || 'À compléter';
  const cAddr = c.address || 'À compléter';
  const cPhone = c.phone || 'À compléter';
  const cEmail = c.email || 'À compléter';
  const cIfu = c.ifu || 'À compléter';
  const cRccm = c.rccm || 'À compléter';

  let mention = '';
  if (d.status === 'annule' || d.status === 'resilie') {
    mention = '<div class="cancel">CONTRAT ' + (d.status === 'annule' ? 'ANNULÉ' : 'RÉSILIÉ') + ' : ' + esc(d.end_reason) + '</div>';
  } else if (d.status === 'brouillon') {
    mention = '<div class="draft-note">Document provisoire (brouillon), non signé.</div>';
  }

  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(d.number) + '</title><style>' +
    '@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#0A1008;margin:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;line-height:1.55}' +
    '.page{max-width:780px;margin:0 auto;padding:0;min-height:256mm;display:flex;flex-direction:column}' +
    '.brand{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:14px;padding-bottom:12px;border-bottom:1.5px solid #157A00}' +
    '.co-name{font-size:15px;font-weight:700;margin-bottom:3px}' +
    '.co-lines{color:#222;font-size:11px}' +
    '.logo{max-height:60px;max-width:180px;object-fit:contain}' +
    '.doc-title{text-align:center;font-size:22px;font-weight:800;color:#157A00;margin:16px 0 4px;letter-spacing:.02em}' +
    '.doc-sub{text-align:center;font-size:11.5px;color:#555;margin-bottom:18px}' +
    'h2{font-size:13px;font-weight:700;color:#157A00;margin:16px 0 6px}' +
    '.parties-box{background:#f7faf5;border:1px solid #d8e0d4;border-radius:6px;padding:12px 14px;margin-bottom:14px}' +
    '.parties-box .party{margin-bottom:6px}.parties-box .party:last-child{margin-bottom:0}' +
    '.parties-box .role{font-weight:700;color:#157A00}' +
    'table.meta{width:100%;border-collapse:collapse;margin:6px 0 14px}' +
    'table.meta td{padding:6px 8px;border:1px solid #d8e0d4}.meta-lbl{width:32%;font-weight:600;background:#f7faf5;color:#222}' +
    '.clauses{white-space:pre-wrap;line-height:1.6;text-align:justify;margin:6px 0 14px}' +
    '.cancel{color:#A12222;font-weight:700;margin:12px 0;padding:8px 10px;border:1px solid #e6b8b8;background:#fdeeee;border-radius:4px}' +
    '.draft-note{color:#8a5a00;font-weight:700;margin:12px 0;padding:8px 10px;border:1px solid #f0d9a8;background:#fff6e4;border-radius:4px}' +
    '.sign-row{display:flex;gap:32px;margin-top:auto;padding-top:30px;page-break-inside:avoid;break-inside:avoid}' +
    '.sign-col{flex:1;text-align:center;font-size:11px}' +
    '.sign-col .role{font-weight:700;margin-bottom:2px}' +
    '.sign-col .line{border-top:1px solid #0A1008;margin-top:56px;padding-top:5px;color:#555}' +
    '.foot{margin-top:18px;border-top:1.5px solid #157A00;padding-top:8px;font-size:10px;color:#555;text-align:center}' +
    '</style></head><body><div class="page">' +
    '<header class="brand">' +
      '<div><div class="co-name">' + esc(cName) + '</div><div class="co-lines">' + esc(cAddr) + '<br>Tél. ' + esc(cPhone) + ' | ' + esc(cEmail) +
      '<br>IFU : ' + esc(cIfu) + ' | RCCM : ' + esc(cRccm) + '</div></div>' +
      '<div><img class="logo" src="' + logoUrl + '" alt="Logo"></div>' +
    '</header>' +
    '<h1 class="doc-title">CONTRAT DE PRESTATION</h1>' +
    '<div class="doc-sub">Référence : ' + esc(d.number) + (d.quote_number ? ' | Devis lié : ' + esc(d.quote_number) : '') + ' | Établi le ' + esc(fr(String(d.created_at || '').slice(0, 10))) + '</div>' +
    '<h2>Entre les parties</h2>' +
    '<div class="parties-box">' +
      '<div class="party"><span class="role">Le prestataire :</span> ' + esc(cName) + ', ' + esc(cAddr) + ' (IFU : ' + esc(cIfu) + ')</div>' +
      '<div class="party"><span class="role">Le client :</span> ' + esc(cl.name || '—') +
        (cl.contact_name ? ', représenté par ' + esc(cl.contact_name) : '') +
        (cl.address ? ', ' + esc(cl.address) : '') + (cl.city ? ', ' + esc(cl.city) : '') +
        (cl.ifu ? ' (IFU : ' + esc(cl.ifu) + ')' : '') + '</div>' +
    '</div>' +
    '<h2>Conditions principales</h2>' +
    '<table class="meta">' +
      '<tr><td class="meta-lbl">Objet de la mission</td><td>' + esc(d.subject) + '</td></tr>' +
      '<tr><td class="meta-lbl">Date de début</td><td>' + esc(fr(d.start_date)) + '</td></tr>' +
      '<tr><td class="meta-lbl">Date de fin</td><td>' + esc(fr(d.end_date)) + '</td></tr>' +
      '<tr><td class="meta-lbl">Montant TTC</td><td><strong>' + esc(money(d.amount)) + '</strong></td></tr>' +
    '</table>' +
    (d.clauses ? '<h2>Clauses et dispositions particulières</h2><div class="clauses">' + esc(d.clauses) + '</div>' : '') +
    mention +
    '<div class="sign-row">' +
      '<div class="sign-col"><div class="role">Le prestataire</div><div>(' + esc(cName) + ')</div><div class="line">Nom, date et signature</div></div>' +
      '<div class="sign-col"><div class="role">Le client</div><div>(' + esc(cl.name || '—') + ')</div><div class="line">« Lu et approuvé », nom, date et signature</div></div>' +
    '</div>' +
    '<footer class="foot">' + esc(cPhone) + ' | ' + esc(cEmail) + ' | IFU ' + esc(cIfu) + ' | RCCM ' + esc(cRccm) + '</footer>' +
    '</div></body></html>';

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
  }, 600);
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
        '<div class="field"><label for="c_client">Client *</label><select id="c_client"' + (locked ? ' disabled' : '') + '><option value="">Choisir un client...</option>' +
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
