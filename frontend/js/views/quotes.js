import { quotesApi } from '../quotes-api.js';
import { clientsApi } from '../clients-api.js';
import { contractsApi } from '../contracts-api.js';
import { invoicesApi } from '../invoices-api.js';
import { session } from '../api.js';
import { esc, icon, toast, confirmDialog, debounce } from '../utils.js';

const ST = { brouillon: 'Brouillon', envoye: 'Envoyé', expire: 'Expiré', accepte: 'Accepté', refuse: 'Refusé', annule: 'Annulé' };
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const pill = (s) => '<span class="qt-pill qt-' + esc(s) + '">' + esc(ST[s] || s) + '</span>';
const fr = (d) => String(d || '').split('-').reverse().join('/');
const qty = (n) => String(Number(n)).replace('.', ',');
const crumb = (label) => '<nav class="cl-crumb" aria-label="Fil d’Ariane"><a href="#/quotes">Devis</a><span aria-hidden="true">›</span><span>' + esc(label) + '</span></nav>';
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
const calc = (l) => {
  const ht = Math.round(l.quantity * l.unit_price * (1 - l.discount / 100));
  const tva = Math.round(ht * l.vat_rate / 100);
  return { ht, tva, ttc: ht + tva };
};

/* ---------- Liste ---------- */
export async function renderQuoteList(root) {
  let status = '';
  let q = '';
  const isAdmin = (session.user || {}).role === 'admin';
  let rows = [];
  let selected = new Set();
  root.innerHTML =
    '<div class="cl-bar">' +
      '<input id="qtQ" type="search" class="cl-q" placeholder="Rechercher un devis (numéro, client, objet)…" aria-label="Rechercher un devis">' +
      '<select id="qtSt" class="cl-st" aria-label="Statut"><option value="">Tous les statuts</option>' +
        Object.keys(ST).map((k) => '<option value="' + k + '">' + ST[k] + '</option>').join('') + '</select>' +
      '<a class="btn btn-primary" href="#/quotes/new">' + icon('plus') + ' Nouveau devis</a>' +
    '</div>' +
    '<section class="card cl-card"><div id="qtBody"><div class="loader">Chargement…</div></div></section>';
  const body = root.querySelector('#qtBody');
  let seq = 0;
  function updateBulk() {
    if (!isAdmin) return;
    const bar = body.querySelector('#qtBulk');
    const cnt = body.querySelector('#qtBulkCount');
    if (bar) bar.hidden = selected.size === 0;
    if (cnt) cnt.textContent = selected.size + ' sélectionné(s)';
    const sa = body.querySelector('#qtSelAll');
    if (sa && rows.length) {
      sa.checked = selected.size === rows.length;
      sa.indeterminate = selected.size > 0 && selected.size < rows.length;
    }
  }
  async function load() {
    const my = ++seq;
    try {
      const list = await quotesApi.list(status, q);
      if (my !== seq) return;
      rows = Array.isArray(list) ? list : [];
      selected = new Set();
      const bulk = isAdmin
        ? '<div class="cl-bulk" id="qtBulk" hidden><strong id="qtBulkCount">0 sélectionné(s)</strong>' +
          '<button type="button" class="btn btn-danger btn-sm" id="qtBulkDel">Supprimer la sélection</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="qtBulkClear">Tout désélectionner</button></div>'
        : '';
      const checkHead = isAdmin ? '<th class="cl-checkcol"><input type="checkbox" id="qtSelAll" class="cl-sel" aria-label="Tout sélectionner"></th>' : '';
      body.innerHTML = rows.length
        ? bulk + '<div class="cl-wrap"><table class="cl-table"><thead><tr>' + checkHead + '<th>Numéro</th><th>Client</th><th>Objet</th><th>Valide jusqu’au</th><th class="qt-r">Montant TTC</th><th>Statut</th></tr></thead><tbody>' +
          rows.map((r) => '<tr>' + (isAdmin ? '<td class="cl-checkcol"><input type="checkbox" class="cl-sel qt-sel" value="' + r.id + '" aria-label="Sélectionner ' + esc(r.number) + '"></td>' : '') +
            '<td><a class="cl-name" href="#/quotes/' + r.id + '">' + esc(r.number) + '</a></td><td>' + esc(r.client_name) + '</td><td>' + esc(r.subject || '—') +
            '</td><td>' + esc(fr(r.valid_until)) + '</td><td class="qt-r">' + esc(money(r.total_ttc)) + '</td><td>' + pill(r.display_status) + '</td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="muted cl-empty">' + (q || status ? 'Aucun devis ne correspond à la recherche.' : 'Aucun devis pour le moment.') + '</p>';
      updateBulk();
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  if (isAdmin) {
    body.addEventListener('change', (e) => {
      if (e.target.id === 'qtSelAll') {
        const on = e.target.checked;
        body.querySelectorAll('.qt-sel').forEach((cb) => { cb.checked = on; });
        selected = new Set(on ? rows.map((r) => r.id) : []);
        updateBulk();
      } else if (e.target.classList.contains('qt-sel')) {
        const id = Number(e.target.value);
        if (e.target.checked) selected.add(id); else selected.delete(id);
        updateBulk();
      }
    });
    body.addEventListener('click', async (e) => {
      if (e.target.closest('#qtBulkClear')) {
        selected.clear();
        body.querySelectorAll('.qt-sel').forEach((cb) => { cb.checked = false; });
        updateBulk();
        return;
      }
      if (e.target.closest('#qtBulkDel')) {
        if (!selected.size) return;
        if (!(await confirmDialog('Supprimer définitivement les ' + selected.size + ' devis sélectionnés ? Les contrats/factures liés seront détachés et conservés.', 'Supprimer'))) return;
        try {
          const r = await quotesApi.bulkDelete(Array.from(selected));
          toast(r.deleted + ' devis supprimé(s)' + (r.skipped ? ' (' + r.skipped + ' ignoré(s))' : ''));
          await load();
        } catch (err) { toast(err.message, 'error'); }
      }
    });
  }
  root.querySelector('#qtQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#qtSt').addEventListener('change', (e) => { status = e.target.value; load(); });
  load();
}

/* ---------- Impression (même méthode que les listes admin : iframe) ---------- */
function printQuote(d) {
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

  const rows = d.items.map((it) => '<tr><td>' + esc(it.description) + '</td><td class="r">' + esc(money(it.unit_price)) +
    '</td><td class="r">' + esc(qty(it.quantity)) + '</td><td class="r">' + esc(String(it.discount).replace('.', ',')) + ' %</td><td class="r">' +
    esc(String(it.vat_rate).replace('.', ',')) + ' %</td><td class="r">' + esc(money(it.line_ht)) + '</td></tr>').join('');

  const expired = d.display_status === 'expire';
  const mention = d.status === 'annule'
    ? '<div class="cancel">DEVIS ANNULÉ : ' + esc(d.cancel_reason) + '</div>'
    : expired
      ? '<div class="expired">Devis expiré le ' + esc(fr(d.valid_until)) + '</div>'
      : '';

  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(d.number) + '</title><style>' +
    '@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#0A1008;margin:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.page{max-width:780px;margin:0 auto;padding:0;min-height:260mm;display:flex;flex-direction:column}' +
    '.brand{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:16px}' +
    '.co-name{font-size:16px;font-weight:700;color:#0A1008;margin-bottom:4px}' +
    '.co-lines{line-height:1.45;color:#222;font-size:11.5px}' +
    '.logo{max-height:70px;max-width:210px;object-fit:contain}' +
    '.title-row{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin:14px 0 18px}' +
    '.doc-title{font-size:32px;font-weight:800;color:#157A00;line-height:1;margin:0}' +
    '.doc-meta{text-align:right;line-height:1.55;font-size:11.5px}.doc-meta strong{color:#0A1008}' +
    '.client-line{display:flex;justify-content:space-between;gap:24px;margin-bottom:16px;font-size:11.5px}' +
    '.cl-box{line-height:1.45}.cl-lbl{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#666;margin-bottom:2px}.cl-name{font-weight:700;font-size:13px}' +
    'table.items{width:100%;border-collapse:collapse;margin-top:8px}' +
    'table.items thead th{background:#157A00;color:#fff;font-weight:700;font-size:11.5px;padding:8px 8px;text-align:left;border:0}' +
    'table.items thead th.r{text-align:right}' +
    'table.items tbody td{padding:7px 8px;border:1px solid #d8e0d4;vertical-align:top}' +
    'table.items tbody tr:nth-child(even) td{background:#f7faf5}' +
    '.r{text-align:right;white-space:nowrap}' +
    '.tot-wrap{display:flex;justify-content:flex-end;margin-top:0}' +
    '.tot-table{width:290px;border-collapse:collapse;font-size:12px}' +
    '.tot-table td{padding:6px 8px;border:1px solid #d8e0d4;text-align:right}' +
    '.tot-table td.lbl{text-align:left;color:#222}' +
    '.tot-table tr.grand td{background:#157A00;color:#fff;font-weight:700;font-size:13px;border-color:#157A00}' +
    '.sum-row{display:flex;justify-content:space-between;gap:24px;margin-top:auto;padding-top:24px;align-items:flex-start}' +
    '.notes{flex:1 1 auto;min-width:0;font-size:11.5px;white-space:pre-wrap;line-height:1.5;color:#222}' +
    '.sign{flex:0 0 240px;text-align:center;font-size:11px;color:#222}' +
    '.sign .line{border-top:1px solid #0A1008;margin-top:46px;padding-top:5px}' +
    '.cancel{color:#A12222;font-weight:700;margin:12px 0;padding:8px 10px;border:1px solid #e6b8b8;background:#fdeeee;border-radius:4px}' +
    '.expired{color:#8a5a00;font-weight:700;margin:12px 0;padding:8px 10px;border:1px solid #f0d9a8;background:#fff6e4;border-radius:4px}' +
    '.foot{margin-top:18px;border-top:1.5px solid #157A00;padding-top:8px;font-size:10px;color:#555;text-align:center}' +
    '</style></head><body><div class="page">' +
    '<header class="brand">' +
      '<div><div class="co-name">' + esc(cName) + '</div><div class="co-lines"><div>' + esc(cAddr) + '</div><div>Tél. ' + esc(cPhone) + ' | ' + esc(cEmail) +
      '</div><div>IFU : ' + esc(cIfu) + ' | RCCM : ' + esc(cRccm) + '</div></div></div>' +
      '<div><img class="logo" src="' + logoUrl + '" alt="Logo"></div>' +
    '</header>' +
    '<div class="title-row">' +
      '<h1 class="doc-title">Devis</h1>' +
      '<div class="doc-meta"><strong>Numéro :</strong> ' + esc(d.number) + '<br><strong>Date :</strong> ' + esc(fr(d.issue_date)) +
      '<br><strong>Valable jusqu’au :</strong> ' + esc(fr(d.valid_until)) + '</div>' +
    '</div>' +
    '<div class="client-line">' +
      '<div class="cl-box"><div class="cl-lbl">Client</div><div class="cl-name">' + esc(cl.name || '—') + '</div>' +
        (cl.contact_name ? '<div>À l’attention de ' + esc(cl.contact_name) + '</div>' : '') +
        (cl.address ? '<div>' + esc(cl.address) + '</div>' : '') +
        ((cl.city || cl.country) ? '<div>' + esc([cl.city, cl.country].filter(Boolean).join(', ')) + '</div>' : '') +
        (cl.ifu ? '<div>IFU : ' + esc(cl.ifu) + '</div>' : '') +
      '</div>' +
      (d.subject ? '<div class="cl-box" style="text-align:right"><div class="cl-lbl">Objet</div><div>' + esc(d.subject) + '</div></div>' : '') +
    '</div>' +
    '<table class="items"><thead><tr><th>Description</th><th class="r">Prix HT</th><th class="r">Qté</th><th class="r">Remise</th><th class="r">TVA</th><th class="r">Total HT</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="tot-wrap"><table class="tot-table"><tr><td class="lbl">Total HT</td><td>' + esc(money(d.total_ht)) + '</td></tr>' +
      '<tr><td class="lbl">TVA</td><td>' + esc(money(d.total_tva)) + '</td></tr>' +
      '<tr class="grand"><td class="lbl">TOTAL TTC</td><td>' + esc(money(d.total_ttc)) + '</td></tr></table></div>' +
    mention +
    '<div class="sum-row">' +
      '<div class="notes">' + (d.notes ? '<strong>Conditions et remarques</strong><br>' + esc(d.notes) : '') + '</div>' +
      '<div class="sign"><div>Bon pour accord<br>Le client</div><div class="line">Signature et date</div></div>' +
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
export async function renderQuoteDetail(root, params) {
  const id = params[0];
  const me = session.user || {};
  let d = await quotesApi.get(id);
  let busy = false;
  let cancelOpen = false;
  let ctr = null;
  async function loadCtr() {
    ctr = null;
    if (d.status === 'accepte') {
      try { const l = await contractsApi.list('', '', '', d.id); ctr = l[0] || null; } catch { ctr = null; }
    }
  }
  await loadCtr();
  let invs = [];
  async function loadInv() {
    invs = [];
    if (d.status === 'accepte') {
      try { invs = (await invoicesApi.list('', '', '', d.id)).rows || []; } catch { invs = []; }
    }
  }
  await loadInv();
  function draw() {
    const ds = d.display_status;
    const nLinked = (d.linked ? d.linked.contracts + d.linked.invoices : 0);
    const btn = [];
    if (['brouillon', 'envoye', 'expire'].includes(ds)) btn.push('<a class="btn btn-ghost" href="#/quotes/' + d.id + '/edit">' + icon('edit') + ' Modifier</a>');
    if (ds === 'brouillon') btn.push('<button type="button" class="btn btn-primary" data-st="envoye">Marquer comme envoyé</button>');
    if (ds === 'envoye') btn.push('<button type="button" class="btn btn-primary" data-st="accepte">Devis accepté</button>');
    if (ds === 'envoye' || ds === 'expire') btn.push('<button type="button" class="btn btn-ghost" data-st="refuse">Devis refusé</button>');
    if (['brouillon', 'envoye', 'expire'].includes(ds) || (ds === 'accepte' && !nLinked)) btn.push('<button type="button" class="btn btn-ghost" data-cancel-open>Annuler le devis</button>');
    if (ds === 'accepte') btn.push(ctr ? '<a class="btn btn-ghost" href="#/contracts/' + ctr.id + '">Voir le contrat ' + esc(ctr.number) + '</a>' : '<button type="button" class="btn btn-primary" data-mkctr>Créer le contrat</button>');
    if (ds === 'accepte') {
      if (invs.length === 1) btn.push('<a class="btn btn-ghost" href="#/invoices/' + invs[0].id + '">Voir la facture ' + esc(invs[0].number || ('Brouillon #' + invs[0].id)) + '</a>');
      else if (invs.length > 1) btn.push('<a class="btn btn-ghost" href="#/invoices">Voir les factures (' + invs.length + ')</a>');
      btn.push('<button type="button" class="btn btn-primary" data-mkinv>Créer une facture</button>');
    }
    btn.push('<button type="button" class="btn btn-ghost" data-print>Imprimer / PDF</button>');
    if (me.role === 'admin') btn.push('<button type="button" class="btn btn-danger" data-del title="Supprimer le devis">' + icon('trash') + ' Supprimer</button>');
    let banner = '';
    if (ds === 'expire') banner = '<div class="cl-banner">Ce devis a expiré le ' + esc(fr(d.valid_until)) + '. Pour l’accepter, prolongez d’abord sa validité avec « Modifier ».</div>';
    else if (ds === 'annule') banner = '<div class="cl-banner">Devis annulé. Motif : ' + esc(d.cancel_reason) + '</div>';
    else if (ds === 'accepte' && nLinked) banner = '<div class="cl-banner">Ce devis a des documents liés : il ne peut plus être annulé.</div>';
    const cancelBox = cancelOpen
      ? '<section class="card cl-box qt-cancel"><h3>Annuler ce devis</h3><div class="field"><label for="qtReason">Motif de l’annulation *</label><textarea id="qtReason" rows="3" maxlength="300"></textarea></div>' +
        '<div class="form-actions"><button type="button" class="btn btn-danger" data-cancel-go>Confirmer l’annulation</button><button type="button" class="btn btn-ghost" data-cancel-close>Retour</button></div></section>'
      : '';
    const lines = d.items.map((it) => '<tr><td>' + esc(it.description) + '</td><td class="qt-r">' + esc(qty(it.quantity)) + '</td><td class="qt-r">' + esc(money(it.unit_price)) +
      '</td><td class="qt-r">' + esc(String(it.discount).replace('.', ',')) + ' %</td><td class="qt-r">' + esc(String(it.vat_rate).replace('.', ',')) + ' %</td><td class="qt-r">' + esc(money(it.line_ht)) + '</td></tr>').join('');
    root.innerHTML =
      crumb(d.number) + banner +
      '<section class="card cl-head"><div><h2 class="cl-title">Devis ' + esc(d.number) + '</h2><div class="cl-pills">' + pill(ds) + '</div></div><div class="cl-btns">' + btn.join('') + '</div></section>' +
      cancelBox +
      '<div class="cl-grid">' +
        '<section class="card cl-box"><h3>Informations</h3><dl class="cl-dl">' +
          '<div><dt>Client</dt><dd><a href="#/clients/' + d.client_id + '">' + esc(d.client.name) + '</a>' + (d.client.status === 'archive' ? ' <span class="cl-pill cl-warn">Archivé</span>' : '') + '</dd></div>' +
          '<div><dt>Objet</dt><dd>' + (d.subject ? esc(d.subject) : '<span class="muted">—</span>') + '</dd></div>' +
          '<div><dt>Émis le</dt><dd>' + esc(fr(d.issue_date)) + '</dd></div>' +
          '<div><dt>Valide jusqu’au</dt><dd>' + esc(fr(d.valid_until)) + '</dd></div>' +
          '<div><dt>Créé par</dt><dd>' + esc(d.created_by_name || '—') + '</dd></div>' +
        '</dl></section>' +
        '<section class="card cl-box"><h3>Montants</h3><dl class="cl-dl">' +
          '<div><dt>Total HT</dt><dd>' + esc(money(d.total_ht)) + '</dd></div>' +
          '<div><dt>TVA</dt><dd>' + esc(money(d.total_tva)) + '</dd></div>' +
          '<div><dt>Total TTC</dt><dd><strong>' + esc(money(d.total_ttc)) + '</strong></dd></div>' +
        '</dl></section>' +
      '</div>' +
      '<section class="card cl-box" style="margin-top:16px"><h3>Lignes du devis</h3><div class="cl-wrap"><table class="cl-table"><thead><tr><th>Désignation</th><th class="qt-r">Qté</th><th class="qt-r">Prix unitaire</th><th class="qt-r">Remise</th><th class="qt-r">TVA</th><th class="qt-r">Total HT</th></tr></thead><tbody>' + lines + '</tbody></table></div></section>' +
      (d.notes ? '<section class="card cl-box" style="margin-top:16px"><h3>Conditions et remarques</h3><p style="white-space:pre-wrap;margin:0">' + esc(d.notes) + '</p></section>' : '');
  }
  draw();
  async function run(fn, msg) {
    if (busy) return;
    busy = true;
    try {
      d = await fn();
      cancelOpen = false;
      draw();
      if (msg) toast(msg);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-mkctr]')) {
      if (busy) return;
      if (!(await confirmDialog('Créer un contrat (brouillon) à partir du devis ' + d.number + ' ?', 'Créer'))) return;
      busy = true;
      try {
        const c = await contractsApi.fromQuote(d.id);
        toast('Contrat créé : ' + c.number);
        location.hash = '#/contracts/' + c.id;
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
      return;
    }
    if (e.target.closest('[data-mkinv]')) {
      if (busy) return;
      if (!(await confirmDialog('Créer une facture (brouillon) à partir du devis ' + d.number + ' ?', 'Créer'))) return;
      busy = true;
      try {
        const f = await invoicesApi.fromQuote(d.id);
        toast('Brouillon de facture créé');
        location.hash = '#/invoices/' + f.id;
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
      return;
    }
    if (e.target.closest('[data-print]')) { printQuote(d); return; }
    if (e.target.closest('[data-cancel-open]')) { cancelOpen = true; draw(); const t = root.querySelector('#qtReason'); if (t) t.focus(); return; }
    if (e.target.closest('[data-cancel-close]')) { cancelOpen = false; draw(); return; }
    if (e.target.closest('[data-cancel-go]')) {
      const reason = root.querySelector('#qtReason').value.trim();
      if (!reason) { toast('Indiquez le motif de l’annulation.', 'error'); return; }
      run(() => quotesApi.setStatus(id, 'annule', reason), 'Devis annulé');
      return;
    }
    const st = e.target.closest('[data-st]');
    if (st) {
      const to = st.dataset.st;
      const ask = {
        envoye: 'Marquer ce devis comme envoyé au client ?',
        accepte: 'Confirmer que le client a accepté ce devis ?',
        refuse: 'Confirmer que le client a refusé ce devis ? Il ne pourra plus être modifié.',
      }[to];
      if (!(await confirmDialog(ask, 'Confirmer'))) return;
      run(() => quotesApi.setStatus(id, to), { envoye: 'Devis marqué comme envoyé', accepte: 'Devis accepté', refuse: 'Devis refusé' }[to]);
      return;
    }
    if (e.target.closest('[data-del]')) {
      const nLinked = (d.linked ? d.linked.contracts + d.linked.invoices : 0);
      const msg = nLinked
        ? 'Supprimer définitivement le devis ' + d.number + ' ? Il est lié à ' + nLinked + ' document(s) (contrats/factures) qui seront conservés mais détachés de ce devis.'
        : 'Supprimer définitivement le devis ' + d.number + ' ? Son numéro ne sera pas réutilisé.';
      if (!(await confirmDialog(msg, 'Supprimer'))) return;
      if (busy) return;
      busy = true;
      try {
        await quotesApi.remove(id);
        toast('Devis supprimé');
        location.hash = '#/quotes';
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
    }
  });
}

/* ---------- Formulaire (création et modification) ---------- */
export async function renderQuoteForm(root, params, query) {
  const id = params && params[0];
  let cur = null;
  if (id) cur = await quotesApi.get(id);
  if (cur && !['brouillon', 'envoye'].includes(cur.status)) {
    root.innerHTML = crumb(cur.number) + '<div class="alert alert-error">Ce devis ne peut plus être modifié.</div>';
    return;
  }
  const clients = await clientsApi.list('actif', '');
  if (cur && !clients.some((c) => c.id === cur.client_id)) clients.push({ id: cur.client_id, name: cur.client.name + ' (archivé)' });
  const pre = query && query.get('client') ? Number(query.get('client')) : 0;
  const issue = cur ? cur.issue_date : isoDate(new Date());
  const lines = cur
    ? cur.items.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount, vat_rate: l.vat_rate }))
    : [{ description: '', quantity: 1, unit_price: 0, discount: 0, vat_rate: 18 }];
  const locked = !!(cur && cur.status === 'envoye');
  const selId = cur ? cur.client_id : pre;
  const rowHtml = (l, i) => '<tr data-i="' + i + '">' +
    '<td><input data-f="description" maxlength="250" value="' + esc(l.description) + '" aria-label="Désignation"></td>' +
    '<td><input data-f="quantity" type="number" min="0" step="0.01" value="' + esc(l.quantity) + '" aria-label="Quantité"></td>' +
    '<td><input data-f="unit_price" type="number" min="0" step="1" value="' + esc(l.unit_price) + '" aria-label="Prix unitaire"></td>' +
    '<td><input data-f="discount" type="number" min="0" max="100" step="0.01" value="' + esc(l.discount) + '" aria-label="Remise en pourcent"></td>' +
    '<td><input data-f="vat_rate" type="number" min="0" max="100" step="0.01" value="' + esc(l.vat_rate) + '" aria-label="TVA en pourcent"></td>' +
    '<td class="qt-r" data-ht>' + esc(money(calc(l).ht)) + '</td>' +
    '<td><button type="button" class="icon-btn icon-btn-sm" data-rm aria-label="Retirer la ligne" title="Retirer">' + icon('trash') + '</button></td></tr>';
  root.innerHTML =
    crumb(cur ? cur.number : 'Nouveau devis') +
    '<form id="qtForm" class="card cl-form" novalidate>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="q_client">Client *</label><select id="q_client"' + (locked ? ' disabled' : '') + '><option value="">Choisir un client...</option>' +
          clients.map((c) => '<option value="' + c.id + '"' + (c.id === selId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>' +
        '<div class="field"><label for="q_subject">Objet du devis</label><input id="q_subject" maxlength="200" value="' + esc(cur ? cur.subject : '') + '"></div>' +
        '<div class="field"><label for="q_issue">Date d’émission *</label><input id="q_issue" type="date" value="' + esc(issue) + '"></div>' +
        '<div class="field"><label for="q_valid">Valable jusqu’au *</label><input id="q_valid" type="date" min="' + esc(issue) + '" value="' + esc(cur ? cur.valid_until : addDays(issue, 30)) + '"></div>' +
      '</div>' +
      (clients.length ? '' : '<p class="muted">Aucun client actif. <a href="#/clients/new">Créez d’abord un client</a>.</p>') +
      '<h3 style="margin:22px 0 10px">Lignes</h3>' +
      '<div class="cl-wrap"><table class="qt-lines"><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Remise %</th><th>TVA %</th><th class="qt-r">Total HT</th><th></th></tr></thead><tbody id="qtRows"></tbody></table></div>' +
      '<button type="button" class="btn btn-ghost" id="qtAdd" style="margin-top:10px">' + icon('plus') + ' Ajouter une ligne</button>' +
      '<div class="qt-tot" id="qtTot"></div>' +
      '<div class="field field-full" style="margin-top:16px"><label for="q_notes">Conditions et remarques</label><textarea id="q_notes" rows="3" maxlength="2000">' + esc(cur ? cur.notes : '') + '</textarea></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">' + (cur ? 'Enregistrer' : 'Créer le devis') + '</button>' +
      '<a class="btn btn-ghost" href="#/quotes' + (cur ? '/' + cur.id : '') + '">Annuler</a></div>' +
    '</form>';
  const form = root.querySelector('#qtForm');
  const issueEl = root.querySelector('#q_issue');
  const validEl = root.querySelector('#q_valid');
  const syncValidMin = () => {
    const v = issueEl.value;
    if (v) {
      validEl.min = v;
      if (validEl.value && validEl.value < v) validEl.value = v;
    } else {
      validEl.removeAttribute('min');
    }
  };
  issueEl.addEventListener('change', syncValidMin);
  validEl.addEventListener('change', () => {
    if (issueEl.value && validEl.value && validEl.value < issueEl.value) {
      validEl.value = issueEl.value;
      toast('La date de validité ne peut pas précéder la date d’émission.', 'error');
    }
  });
  syncValidMin();
  const tbody = root.querySelector('#qtRows');
  const drawRows = () => { tbody.innerHTML = lines.map(rowHtml).join(''); drawTotals(); };
  function drawTotals() {
    let ht = 0, tva = 0;
    lines.forEach((l) => { const c = calc(l); ht += c.ht; tva += c.tva; });
    root.querySelector('#qtTot').innerHTML =
      '<div><span>Total HT</span><strong>' + esc(money(ht)) + '</strong></div><div><span>TVA</span><strong>' + esc(money(tva)) + '</strong></div><div class="qt-grand"><span>Total TTC</span><strong>' + esc(money(ht + tva)) + '</strong></div>';
  }
  drawRows();
  tbody.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-f]');
    if (!inp) return;
    const tr = inp.closest('tr');
    const l = lines[Number(tr.dataset.i)];
    const f = inp.dataset.f;
    if (f === 'description') l.description = inp.value;
    else { const n = Number(String(inp.value).replace(',', '.')); l[f] = Number.isFinite(n) ? n : 0; }
    tr.querySelector('[data-ht]').textContent = money(calc(l).ht);
    drawTotals();
  });
  tbody.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (!rm) return;
    if (lines.length === 1) { toast('Un devis doit comporter au moins une ligne.', 'error'); return; }
    lines.splice(Number(rm.closest('tr').dataset.i), 1);
    drawRows();
  });
  root.querySelector('#qtAdd').addEventListener('click', () => {
    lines.push({ description: '', quantity: 1, unit_price: 0, discount: 0, vat_rate: 18 });
    drawRows();
    const last = tbody.querySelector('tr:last-child [data-f="description"]');
    if (last) last.focus();
  });
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const issueVal = root.querySelector('#q_issue').value;
    const validVal = root.querySelector('#q_valid').value;
    if (validVal < issueVal) { toast('La date de validité ne peut pas précéder la date d’émission.', 'error'); return; }
    const body = {
      client_id: locked ? cur.client_id : root.querySelector('#q_client').value,
      subject: root.querySelector('#q_subject').value,
      issue_date: root.querySelector('#q_issue').value,
      valid_until: root.querySelector('#q_valid').value,
      notes: root.querySelector('#q_notes').value,
      items: lines,
    };
    busy = true;
    const b = form.querySelector('[type="submit"]');
    b.disabled = true;
    try {
      const r = cur ? await quotesApi.update(cur.id, body) : await quotesApi.create(body);
      toast(cur ? 'Devis modifié' : 'Devis créé : ' + r.number);
      location.hash = '#/quotes/' + r.id;
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
    }
    busy = false;
  });
}
