import { invoicesApi } from '../invoices-api.js';
import { clientsApi } from '../clients-api.js';
import { session, downloadCsv } from '../api.js';
import { esc, icon, toast, confirmDialog, debounce } from '../utils.js';
const ST = { brouillon: 'Brouillon', brouillon_annule: 'Brouillon annulé', emise: 'Émise', partielle: 'Partiellement payée', payee: 'Payée', en_retard: 'En retard', annulee: 'Annulée' };
const FILTERS = ['brouillon', 'emise', 'partielle', 'payee', 'en_retard', 'annulee'];
const METHODS = { especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile Money', cheque: 'Chèque' };
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const pill = (s) => '<span class="fa-pill fa-' + esc(s) + '">' + esc(ST[s] || s) + '</span>';
const fr = (d) => String(d || '').split('-').reverse().join('/');
const qty = (n) => String(Number(n)).replace('.', ',');
const label = (r) => r.number || ('Brouillon #' + r.id);
const crumb = (txt) => '<nav class="cl-crumb" aria-label="Fil d’Ariane"><a href="#/invoices">Factures</a><span aria-hidden="true">›</span><span>' + esc(txt) + '</span></nav>';
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
const calc = (l) => {
  const ht = Math.round(l.quantity * l.unit_price * (1 - l.discount / 100));
  const tva = Math.round(ht * l.vat_rate / 100);
  return { ht, tva, ttc: ht + tva };
};
const tabs = (cur) => '<div class="fa-tabs"><a class="fa-tab' + (cur === 'f' ? ' fa-on' : '') + '" href="#/invoices">Factures</a>' +
  '<a class="fa-tab' + (cur === 'p' ? ' fa-on' : '') + '" href="#/invoices/payments">Paiements reçus</a></div>';
const kpi = (name, val, sub, cls) => '<div class="fa-kpi ' + (cls || '') + '"><span>' + esc(name) + '</span><strong>' + esc(money(val)) + '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
/* ---------- Liste des factures ---------- */
export async function renderInvoiceList(root) {
  let status = '';
  let q = '';
  root.innerHTML = tabs('f') +
    '<div class="cl-bar">' +
      '<input id="faQ" type="search" class="cl-q" placeholder="Rechercher une facture (numéro, client, objet, devis)…" aria-label="Rechercher une facture">' +
      '<select id="faSt" class="cl-st" aria-label="Statut"><option value="">Tous les statuts</option>' +
        FILTERS.map((k) => '<option value="' + k + '">' + ST[k] + '</option>').join('') + '</select>' +
      '<button type="button" class="btn btn-ghost" id="faExp">Exporter CSV</button>' +
      '<a class="btn btn-primary" href="#/invoices/new">' + icon('plus') + ' Nouvelle facture</a>' +
    '</div>' +
    '<div id="faTot"></div>' +
    '<section class="card cl-card"><div id="faBody"><div class="loader">Chargement…</div></div></section>';
  const body = root.querySelector('#faBody');
  const tot = root.querySelector('#faTot');
  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const res = await invoicesApi.list(status, q);
      if (my !== seq) return;
      const t = res.totals;
      tot.innerHTML = '<div class="fa-totals">' + kpi('Facturé', t.billed) + kpi('Encaissé', t.collected) + kpi('Reste à encaisser', t.rest) +
        kpi('En retard', t.late, t.late_count ? t.late_count + (t.late_count > 1 ? ' factures' : ' facture') : '', t.late ? 'fa-late' : '') + '</div>' +
        '<p class="muted fa-note">Les totaux ne comptent que les factures émises.</p>';
      const rows = res.rows;
      body.innerHTML = rows.length
        ? '<div class="cl-wrap"><table class="cl-table"><thead><tr><th>Numéro</th><th>Client</th><th>Objet</th><th>Échéance</th><th class="fa-r">Montant TTC</th><th class="fa-r">Reste à payer</th><th>Statut</th></tr></thead><tbody>' +
          rows.map((r) => '<tr><td><a class="cl-name" href="#/invoices/' + r.id + '">' + esc(label(r)) + '</a></td><td>' + esc(r.client_name) + '</td><td>' + esc(r.subject || '—') +
            '</td><td>' + (r.status === 'emise' ? esc(fr(r.due_date)) : '—') + '</td><td class="fa-r">' + esc(money(r.total_ttc)) + '</td><td class="fa-r">' +
            (r.status === 'emise' ? esc(money(r.balance)) : '—') + '</td><td>' + pill(r.display_status) + '</td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="muted cl-empty">' + (q || status ? 'Aucune facture ne correspond à la recherche.' : 'Aucune facture pour le moment.') + '</p>';
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  root.querySelector('#faQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#faSt').addEventListener('change', (e) => { status = e.target.value; load(); });
  root.querySelector('#faExp').addEventListener('click', async () => {
    try { await downloadCsv('/exports/invoices.csv' + (status ? '?status=' + encodeURIComponent(status) : '')); toast('Export CSV téléchargé'); }
    catch (e) { toast(e.message, 'error'); }
  });
  load();
}
/* ---------- Paiements reçus ---------- */
export async function renderPaymentList(root) {
  let q = '', method = '', from = '', to = '';
  root.innerHTML = tabs('p') +
    '<div class="cl-bar">' +
      '<input id="fpQ" type="search" class="cl-q" placeholder="Rechercher (facture, client, référence)…" aria-label="Rechercher un paiement">' +
      '<select id="fpM" class="cl-st" aria-label="Mode de paiement"><option value="">Tous les modes</option>' +
        Object.keys(METHODS).map((k) => '<option value="' + k + '">' + METHODS[k] + '</option>').join('') + '</select>' +
      '<label class="fa-dt">Du <input id="fpFrom" type="date" aria-label="Du"></label>' +
      '<label class="fa-dt">Au <input id="fpTo" type="date" aria-label="Au"></label>' +
      '<button type="button" class="btn btn-ghost" id="fpExp">Exporter CSV</button>' +
    '</div>' +
    '<div id="fpTot"></div>' +
    '<section class="card cl-card"><div id="fpBody"><div class="loader">Chargement…</div></div></section>';
  const body = root.querySelector('#fpBody');
  const tot = root.querySelector('#fpTot');
  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const res = await invoicesApi.payments(q, method, from, to);
      if (my !== seq) return;
      tot.innerHTML = '<div class="fa-totals">' + kpi('Total encaissé (selon les filtres)', res.total, res.rows.length + (res.rows.length > 1 ? ' paiements' : ' paiement')) + '</div>';
      body.innerHTML = res.rows.length
        ? '<div class="cl-wrap"><table class="cl-table"><thead><tr><th>Date</th><th>Facture</th><th>Client</th><th>Mode</th><th>Référence</th><th class="fa-r">Montant</th></tr></thead><tbody>' +
          res.rows.map((r) => '<tr><td>' + esc(fr(r.paid_at)) + '</td><td><a class="cl-name" href="#/invoices/' + r.invoice_id + '">' + esc(r.invoice_number || '—') + '</a></td><td>' + esc(r.client_name) +
            '</td><td>' + esc(METHODS[r.method] || r.method) + '</td><td>' + esc(r.reference || '—') + '</td><td class="fa-r">' + esc(money(r.amount)) + '</td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="muted cl-empty">' + (q || method || from || to ? 'Aucun paiement ne correspond aux filtres.' : 'Aucun paiement enregistré pour le moment.') + '</p>';
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  root.querySelector('#fpQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#fpM').addEventListener('change', (e) => { method = e.target.value; load(); });
  root.querySelector('#fpFrom').addEventListener('change', (e) => { from = e.target.value; load(); });
  root.querySelector('#fpTo').addEventListener('change', (e) => { to = e.target.value; load(); });
  root.querySelector('#fpExp').addEventListener('click', async () => {
    const qs = [];
    if (method) qs.push('method=' + encodeURIComponent(method));
    if (from) qs.push('from=' + encodeURIComponent(from));
    if (to) qs.push('to=' + encodeURIComponent(to));
    try { await downloadCsv('/exports/payments.csv' + (qs.length ? '?' + qs.join('&') : '')); toast('Export CSV téléchargé'); }
    catch (e) { toast(e.message, 'error'); }
  });
  load();
}
/* ---------- Impression : d'après la copie figée (client + société à l'émission) ---------- */
function printInvoice(d) {
  const c = d.company || {};
  const cl = d.client || {};
  const rows = d.items.map((it) => '<tr><td>' + esc(it.description) + '</td><td class="r">' + esc(qty(it.quantity)) + '</td><td class="r">' + esc(money(it.unit_price)) +
    '</td><td class="r">' + esc(String(it.discount).replace('.', ',')) + ' %</td><td class="r">' + esc(String(it.vat_rate).replace('.', ',')) + ' %</td><td class="r">' + esc(money(it.line_ht)) + '</td></tr>').join('');
  const pays = d.payments.length
    ? '<table class="tot"><tr><td colspan="2"><strong>Paiements reçus</strong></td></tr>' + d.payments.map((p) => '<tr><td>' + esc(fr(p.paid_at)) + ' — ' + esc(METHODS[p.method] || p.method) + '</td><td class="r">' + esc(money(p.amount)) + '</td></tr>').join('') +
      '<tr class="g"><td>Reste à payer</td><td class="r">' + esc(money(d.balance)) + '</td></tr></table>'
    : '';
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(label(d)) + '</title><style>' +
    'body{font-family:Arial,sans-serif;font-size:12px;color:#0A1008;margin:24px}h1{font-size:22px;margin:0 0 4px;color:#157A00}' +
    '.top{display:flex;justify-content:space-between;gap:24px;margin-bottom:22px}.box{line-height:1.5}.muted{color:#555}' +
    'table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}th{background:#e9f7e4}.r{text-align:right}' +
    '.tot{margin:14px 0 0 auto;width:320px}.tot td{border:0;padding:3px 0}.tot .g td{border-top:2px solid #0A1008;font-weight:bold;font-size:14px;padding-top:6px}' +
    '.notes{margin-top:18px;white-space:pre-wrap}.cancel{color:#A12222;font-weight:bold;margin-top:10px}</style></head><body>' +
    '<div class="top"><div class="box"><strong style="font-size:15px">' + esc(c.name) + '</strong><br>' + esc(c.address) + '<br>Tél. ' + esc(c.phone) + ' — ' + esc(c.email) +
    '<br>IFU : ' + esc(c.ifu) + ' — RCCM : ' + esc(c.rccm) + '</div>' +
    '<div class="box" style="text-align:right"><h1>FACTURE ' + esc(label(d)) + '</h1>' + (d.issue_date ? 'Émise le ' + esc(fr(d.issue_date)) + '<br>' : '') + 'Échéance : ' + esc(fr(d.due_date)) +
    (d.quote_number ? '<br>Devis : ' + esc(d.quote_number) : '') + '</div></div>' +
    '<div class="box"><strong>Client</strong><br>' + esc(cl.name) + (cl.contact_name ? '<br>À l’attention de ' + esc(cl.contact_name) : '') +
    (cl.address ? '<br>' + esc(cl.address) : '') + (cl.city ? ', ' + esc(cl.city) : '') + (cl.ifu ? '<br>IFU : ' + esc(cl.ifu) : '') + '</div>' +
    (d.subject ? '<p><strong>Objet :</strong> ' + esc(d.subject) + '</p>' : '') +
    '<table><thead><tr><th>Désignation</th><th class="r">Qté</th><th class="r">Prix unitaire</th><th class="r">Remise</th><th class="r">TVA</th><th class="r">Total HT</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<table class="tot"><tr><td>Total HT</td><td class="r">' + esc(money(d.total_ht)) + '</td></tr><tr><td>TVA</td><td class="r">' + esc(money(d.total_tva)) +
    '</td></tr><tr class="g"><td>Total TTC</td><td class="r">' + esc(money(d.total_ttc)) + '</td></tr></table>' + pays +
    (d.notes ? '<div class="notes"><strong>Conditions et remarques</strong><br>' + esc(d.notes) + '</div>' : '') +
    (d.status === 'annulee' ? '<div class="cancel">FACTURE ANNULÉE — ' + esc(d.cancel_reason) + '</div>' : '') +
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
export async function renderInvoiceDetail(root, params) {
  const id = params[0];
  const me = session.user || {};
  let d = await invoicesApi.get(id);
  let busy = false;
  let cancelOpen = false;
  function draw() {
    const ds = d.display_status;
    const draft = d.status === 'brouillon';
    const issued = d.status === 'emise';
    const btn = [];
    if (draft) btn.push('<a class="btn btn-ghost" href="#/invoices/' + d.id + '/edit">' + icon('edit') + ' Modifier</a>');
    if (draft) btn.push('<button type="button" class="btn btn-primary" data-issue>Émettre la facture</button>');
    if (draft || (issued && !d.payments.length)) btn.push('<button type="button" class="btn btn-ghost" data-cancel-open>Annuler la facture</button>');
    btn.push('<button type="button" class="btn btn-ghost" data-print>Imprimer / PDF</button>');
    if (me.role === 'admin' && draft) btn.push('<button type="button" class="btn btn-danger" data-del>Supprimer le brouillon</button>');
    let banner = '';
    if (ds === 'annulee' || ds === 'brouillon_annule') banner = '<div class="cl-banner">Facture annulée. Motif : ' + esc(d.cancel_reason) + '</div>';
    else if (ds === 'en_retard') banner = '<div class="cl-banner">Facture en retard : l’échéance du ' + esc(fr(d.due_date)) + ' est dépassée. Reste à payer : ' + esc(money(d.balance)) + '.</div>';
    else if (draft && d.client_archived) banner = '<div class="cl-banner">Ce client est archivé : désarchivez-le avant d’émettre cette facture.</div>';
    else if (issued && d.payments.length) banner = '<div class="cl-banner">Cette facture a des paiements : elle ne peut plus être annulée.</div>';
    const cancelBox = cancelOpen
      ? '<section class="card cl-box qt-cancel"><h3>Annuler cette facture</h3><div class="field"><label for="faReason">Motif de l’annulation *</label><textarea id="faReason" rows="3" maxlength="300"></textarea></div>' +
        '<div class="form-actions"><button type="button" class="btn btn-danger" data-cancel-go>Confirmer l’annulation</button><button type="button" class="btn btn-ghost" data-cancel-close>Retour</button></div></section>'
      : '';
    const lines = d.items.map((it) => '<tr><td>' + esc(it.description) + '</td><td class="fa-r">' + esc(qty(it.quantity)) + '</td><td class="fa-r">' + esc(money(it.unit_price)) +
      '</td><td class="fa-r">' + esc(String(it.discount).replace('.', ',')) + ' %</td><td class="fa-r">' + esc(String(it.vat_rate).replace('.', ',')) + ' %</td><td class="fa-r">' + esc(money(it.line_ht)) + '</td></tr>').join('');
    const quoteRow = d.quote_id ? '<div><dt>Devis</dt><dd><a href="#/quotes/' + d.quote_id + '">' + esc(d.quote_number || ('#' + d.quote_id)) + '</a></dd></div>' : '';
    const remainRow = (draft && d.quote_id && typeof d.quote_remaining === 'number') ? '<div><dt>Reste à facturer sur le devis</dt><dd>' + esc(money(d.quote_remaining)) + '</dd></div>' : '';
    const amounts = '<div><dt>Total HT</dt><dd>' + esc(money(d.total_ht)) + '</dd></div><div><dt>TVA</dt><dd>' + esc(money(d.total_tva)) + '</dd></div>' +
      '<div><dt>Total TTC</dt><dd><strong>' + esc(money(d.total_ttc)) + '</strong></dd></div>' +
      (issued ? '<div><dt>Déjà payé</dt><dd>' + esc(money(d.paid)) + '</dd></div><div><dt>Reste à payer</dt><dd><strong>' + esc(money(d.balance)) + '</strong></dd></div>' : '');
    const payRows = d.payments.map((p) => '<tr><td>' + esc(fr(p.paid_at)) + '</td><td>' + esc(METHODS[p.method] || p.method) + '</td><td>' + esc(p.reference || '—') +
      '</td><td class="fa-r">' + esc(money(p.amount)) + '</td><td>' + esc(p.created_by_name || '—') + '</td><td>' +
      (me.role === 'admin' ? '<button type="button" class="icon-btn icon-btn-sm" data-delpay="' + p.id + '" aria-label="Supprimer ce paiement" title="Supprimer ce paiement">' + icon('trash') + '</button>' : '') + '</td></tr>').join('');
    const paySection = issued
      ? '<section class="card cl-box" style="margin-top:16px"><h3>Paiements</h3>' +
        (d.payments.length
          ? '<div class="cl-wrap"><table class="cl-table"><thead><tr><th>Date</th><th>Mode</th><th>Référence</th><th class="fa-r">Montant</th><th>Saisi par</th><th></th></tr></thead><tbody>' + payRows + '</tbody></table></div>'
          : '<p class="muted" style="margin:0">Aucun paiement enregistré.</p>') + '</section>'
      : '';
    const payForm = (issued && d.balance > 0)
      ? '<section class="card cl-box" style="margin-top:16px"><h3>Enregistrer un paiement</h3><form id="faPay" novalidate><div class="form-grid">' +
        '<div class="field"><label for="fp_amount">Montant (FCFA) *</label><input id="fp_amount" type="number" min="1" step="1" value="' + esc(d.balance) + '"></div>' +
        '<div class="field"><label for="fp_date">Date du paiement *</label><input id="fp_date" type="date" min="' + esc(d.issue_date) + '" value="' + esc(isoDate(new Date())) + '"></div>' +
        '<div class="field"><label for="fp_method">Mode de paiement *</label><select id="fp_method">' + Object.keys(METHODS).map((k) => '<option value="' + k + '">' + METHODS[k] + '</option>').join('') + '</select></div>' +
        '<div class="field"><label for="fp_ref">Référence</label><input id="fp_ref" maxlength="100" placeholder="N° de transaction, de chèque…"></div>' +
        '</div><div class="form-actions"><button class="btn btn-primary" type="submit">Enregistrer le paiement</button></div></form></section>'
      : '';
    root.innerHTML =
      crumb(label(d)) + banner +
      '<section class="card cl-head"><div><h2 class="cl-title">Facture ' + esc(label(d)) + '</h2><div class="cl-pills">' + pill(ds) + '</div></div><div class="cl-btns">' + btn.join('') + '</div></section>' +
      cancelBox +
      '<div class="cl-grid">' +
        '<section class="card cl-box"><h3>Informations</h3><dl class="cl-dl">' +
          '<div><dt>Client</dt><dd><a href="#/clients/' + d.client_id + '">' + esc(d.client ? d.client.name : '—') + '</a>' + (d.client_archived ? ' <span class="cl-pill cl-warn">Archivé</span>' : '') + '</dd></div>' +
          '<div><dt>Objet</dt><dd>' + (d.subject ? esc(d.subject) : '<span class="muted">—</span>') + '</dd></div>' +
          (d.issue_date ? '<div><dt>Émise le</dt><dd>' + esc(fr(d.issue_date)) + '</dd></div>' : '') +
          '<div><dt>Échéance</dt><dd>' + esc(fr(d.due_date)) + '</dd></div>' +
          quoteRow + remainRow +
          '<div><dt>Créée par</dt><dd>' + esc(d.created_by_name || '—') + '</dd></div>' +
        '</dl></section>' +
        '<section class="card cl-box"><h3>Montants</h3><dl class="cl-dl">' + amounts + '</dl></section>' +
      '</div>' +
      '<section class="card cl-box" style="margin-top:16px"><h3>Lignes de la facture</h3><div class="cl-wrap"><table class="cl-table"><thead><tr><th>Désignation</th><th class="fa-r">Qté</th><th class="fa-r">Prix unitaire</th><th class="fa-r">Remise</th><th class="fa-r">TVA</th><th class="fa-r">Total HT</th></tr></thead><tbody>' + lines + '</tbody></table></div></section>' +
      paySection + payForm +
      (d.notes ? '<section class="card cl-box" style="margin-top:16px"><h3>Conditions et remarques</h3><p style="white-space:pre-wrap;margin:0">' + esc(d.notes) + '</p></section>' : '');
  }
  draw();
  // Après chaque action, la fiche est relue depuis le serveur (jamais d'état deviné).
  async function run(fn, msg) {
    if (busy) return;
    busy = true;
    try {
      await fn();
      d = await invoicesApi.get(id);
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
    if (e.target.closest('[data-print]')) { printInvoice(d); return; }
    if (e.target.closest('[data-cancel-open]')) { cancelOpen = true; draw(); const t = root.querySelector('#faReason'); if (t) t.focus(); return; }
    if (e.target.closest('[data-cancel-close]')) { cancelOpen = false; draw(); return; }
    if (e.target.closest('[data-cancel-go]')) {
      const reason = root.querySelector('#faReason').value.trim();
      if (!reason) { toast('Indiquez le motif de l’annulation.', 'error'); return; }
      run(() => invoicesApi.cancel(id, reason), 'Facture annulée');
      return;
    }
    if (e.target.closest('[data-issue]')) {
      if (!(await confirmDialog('Émettre cette facture ? Un numéro définitif sera attribué et elle ne pourra plus être modifiée.', 'Émettre'))) return;
      run(() => invoicesApi.issue(id), 'Facture émise');
      return;
    }
    const dp = e.target.closest('[data-delpay]');
    if (dp) {
      const p = d.payments.find((x) => String(x.id) === dp.dataset.delpay);
      if (!p) return;
      if (!(await confirmDialog('Supprimer le paiement de ' + money(p.amount) + ' du ' + fr(p.paid_at) + ' ? Le solde et le statut seront recalculés.', 'Supprimer'))) return;
      run(() => invoicesApi.deletePayment(id, p.id), 'Paiement supprimé');
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog('Supprimer définitivement ce brouillon ?', 'Supprimer'))) return;
      if (busy) return;
      busy = true;
      try {
        await invoicesApi.remove(id);
        toast('Brouillon supprimé');
        location.hash = '#/invoices';
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
    }
  });
  root.addEventListener('submit', (e) => {
    if (e.target.id !== 'faPay') return;
    e.preventDefault();
    const amount = Number(root.querySelector('#fp_amount').value);
    if (!Number.isInteger(amount) || amount <= 0) { toast('Le montant doit être un nombre entier de FCFA, supérieur à 0.', 'error'); return; }
    const body = {
      amount,
      paid_at: root.querySelector('#fp_date').value,
      method: root.querySelector('#fp_method').value,
      reference: root.querySelector('#fp_ref').value,
    };
    run(() => invoicesApi.addPayment(id, body), 'Paiement enregistré');
  });
}
/* ---------- Formulaire (création et modification d'un brouillon) ---------- */
export async function renderInvoiceForm(root, params, query) {
  const id = params && params[0];
  let cur = null;
  if (id) cur = await invoicesApi.get(id);
  if (cur && cur.status !== 'brouillon') {
    root.innerHTML = crumb(label(cur)) + '<div class="alert alert-error">Cette facture n’est plus un brouillon : elle ne peut plus être modifiée.</div>';
    return;
  }
  const clients = await clientsApi.list('actif', '');
  if (cur && !clients.some((c) => c.id === cur.client_id)) clients.push({ id: cur.client_id, name: (cur.client ? cur.client.name : 'Client') + ' (archivé)' });
  const pre = query && query.get('client') ? Number(query.get('client')) : 0;
  const lines = cur
    ? cur.items.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount, vat_rate: l.vat_rate }))
    : [{ description: '', quantity: 1, unit_price: 0, discount: 0, vat_rate: 18 }];
  const locked = !!(cur && cur.quote_id);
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
    crumb(cur ? label(cur) : 'Nouvelle facture') +
    (locked ? '<div class="cl-banner">Facture issue du devis ' + esc(cur.quote_number || ('#' + cur.quote_id)) + ' : le client ne peut pas être changé. Le plafond de facturation du devis est contrôlé à l’émission.</div>' : '') +
    '<form id="faForm" class="card cl-form" novalidate>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="f_client">Client *</label><select id="f_client"' + (locked ? ' disabled' : '') + '><option value="">— Choisir un client —</option>' +
          clients.map((c) => '<option value="' + c.id + '"' + (c.id === selId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>' +
        '<div class="field"><label for="f_subject">Objet de la facture</label><input id="f_subject" maxlength="200" value="' + esc(cur ? cur.subject : '') + '"></div>' +
        '<div class="field"><label for="f_due">Échéance de paiement *</label><input id="f_due" type="date" value="' + esc(cur ? cur.due_date : addDays(isoDate(new Date()), 30)) + '"></div>' +
      '</div>' +
      (clients.length ? '' : '<p class="muted">Aucun client actif. <a href="#/clients/new">Créez d’abord un client</a>.</p>') +
      '<h3 style="margin:22px 0 10px">Lignes</h3>' +
      '<div class="cl-wrap"><table class="qt-lines"><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Remise %</th><th>TVA %</th><th class="qt-r">Total HT</th><th></th></tr></thead><tbody id="faRows"></tbody></table></div>' +
      '<button type="button" class="btn btn-ghost" id="faAdd" style="margin-top:10px">' + icon('plus') + ' Ajouter une ligne</button>' +
      '<div class="qt-tot" id="faTotForm"></div>' +
      '<div class="field field-full" style="margin-top:16px"><label for="f_notes">Conditions et remarques</label><textarea id="f_notes" rows="3" maxlength="2000">' + esc(cur ? cur.notes : '') + '</textarea></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">' + (cur ? 'Enregistrer' : 'Créer le brouillon') + '</button>' +
      '<a class="btn btn-ghost" href="#/invoices' + (cur ? '/' + cur.id : '') + '">Annuler</a></div>' +
    '</form>';
  const form = root.querySelector('#faForm');
  const tbody = root.querySelector('#faRows');
  const drawRows = () => { tbody.innerHTML = lines.map(rowHtml).join(''); drawTotals(); };
  function drawTotals() {
    let ht = 0, tva = 0;
    lines.forEach((l) => { const c = calc(l); ht += c.ht; tva += c.tva; });
    root.querySelector('#faTotForm').innerHTML =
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
    if (lines.length === 1) { toast('Une facture doit comporter au moins une ligne.', 'error'); return; }
    lines.splice(Number(rm.closest('tr').dataset.i), 1);
    drawRows();
  });
  root.querySelector('#faAdd').addEventListener('click', () => {
    lines.push({ description: '', quantity: 1, unit_price: 0, discount: 0, vat_rate: 18 });
    drawRows();
    const last = tbody.querySelector('tr:last-child [data-f="description"]');
    if (last) last.focus();
  });
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const body = {
      client_id: locked ? cur.client_id : root.querySelector('#f_client').value,
      subject: root.querySelector('#f_subject').value,
      due_date: root.querySelector('#f_due').value,
      notes: root.querySelector('#f_notes').value,
      items: lines,
    };
    busy = true;
    const b = form.querySelector('[type="submit"]');
    b.disabled = true;
    try {
      const r = cur ? await invoicesApi.update(cur.id, body) : await invoicesApi.create(body);
      toast(cur ? 'Brouillon enregistré' : 'Brouillon créé');
      location.hash = '#/invoices/' + r.id;
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
    }
    busy = false;
  });
}
