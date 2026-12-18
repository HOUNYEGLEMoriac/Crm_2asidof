import { clientsApi } from '../clients-api.js';
import { session, downloadCsv } from '../api.js';
import { esc, icon, toast, confirmDialog, formatDate, whatsappLink, debounce } from '../utils.js';

const TYPE_LABEL = { entreprise: 'Entreprise', particulier: 'Particulier' };
const FIELDS = ['type', 'name', 'contact_name', 'email', 'phone', 'whatsapp', 'address', 'city', 'country', 'ifu', 'notes'];
const typePill = (t) => '<span class="cl-pill cl-grey">' + esc(TYPE_LABEL[t] || t) + '</span>';
const statusPill = (s) => (s === 'archive' ? '<span class="cl-pill cl-warn">Archivé</span>' : '<span class="cl-pill">Actif</span>');
const crumb = (label) => '<nav class="cl-crumb" aria-label="Fil d’Ariane"><a href="#/clients">Clients</a><span aria-hidden="true">›</span><span>' + esc(label) + '</span></nav>';

function tableHtml(rows) {
  return '<div class="cl-wrap"><table class="cl-table"><thead><tr><th>Client</th><th>Type</th><th>Téléphone</th><th>E-mail</th><th>Ville</th><th>Statut</th></tr></thead><tbody>' +
    rows.map((c) => '<tr><td><a class="cl-name" href="#/clients/' + c.id + '">' + esc(c.name) + '</a>' +
      (c.contact_name ? '<span class="cl-sub">' + esc(c.contact_name) + '</span>' : '') + '</td>' +
      '<td>' + typePill(c.type) + '</td><td>' + esc(c.phone || '—') + '</td><td>' + esc(c.email || '—') + '</td><td>' + esc(c.city || '—') + '</td><td>' + statusPill(c.status) + '</td></tr>').join('') +
    '</tbody></table></div>';
}

export async function renderClientList(root) {
  let status = 'actif';
  let q = '';
  root.innerHTML =
    '<div class="cl-bar">' +
      '<input id="clQ" type="search" class="cl-q" placeholder="Rechercher un client (nom, contact, e-mail, téléphone, ville)…" aria-label="Rechercher un client">' +
      '<select id="clSt" class="cl-st" aria-label="Afficher"><option value="actif">Clients actifs</option><option value="archive">Clients archivés</option><option value="all">Tous les clients</option></select>' +
      '<button type="button" class="btn btn-ghost" id="clExp">Exporter CSV</button>' +
      '<a class="btn btn-primary" href="#/clients/new">' + icon('plus') + ' Nouveau client</a>' +
    '</div>' +
    '<section class="card cl-card"><div id="clBody"><div class="loader">Chargement…</div></div></section>';
  const body = root.querySelector('#clBody');
  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const rows = await clientsApi.list(status, q);
      if (my !== seq) return;
      if (rows.length) body.innerHTML = tableHtml(rows);
      else {
        const msg = q ? 'Aucun client ne correspond à la recherche.'
          : status === 'archive' ? 'Aucun client archivé.'
          : 'Aucun client pour le moment. Créez-en un, ou convertissez un prospect validé depuis sa fiche.';
        body.innerHTML = '<p class="muted cl-empty">' + msg + '</p>';
      }
    } catch (e) {
      if (my === seq) body.innerHTML = '<div class="alert alert-error">' + esc(e.message) + '</div>';
    }
  }
  root.querySelector('#clQ').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 250));
  root.querySelector('#clSt').addEventListener('change', (e) => { status = e.target.value; load(); });
  root.querySelector('#clExp').addEventListener('click', async () => {
    try { await downloadCsv('/exports/clients.csv?status=' + encodeURIComponent(status)); toast('Export CSV téléchargé'); }
    catch (e) { toast(e.message, 'error'); }
  });
  load();
}

export async function renderClientDetail(root, params) {
  const id = params[0];
  const me = session.user || {};
  let c = await clientsApi.get(id);
  let busy = false;
  function draw() {
    const archived = c.status === 'archive';
    const tel = String(c.phone || '').replace(/\s+/g, '');
    const wa = c.whatsapp ? whatsappLink(c.whatsapp) : '';
    const dd = (label, html) => '<div><dt>' + label + '</dt><dd>' + (html || '<span class="muted">—</span>') + '</dd></div>';
    let origin = 'Créé directement';
    if (c.prospect_id) {
      origin = me.role === 'admin'
        ? 'Converti depuis le prospect <a href="#/prospects/' + c.prospect_id + '">' + esc(c.prospect_name || 'fiche prospect') + '</a>'
        : 'Converti depuis un prospect';
    }
    root.innerHTML =
      crumb(c.name) +
      (archived ? '<div class="cl-banner">Client archivé : ses documents restent consultables, mais aucun nouveau devis, contrat ou facture ne peut lui être créé tant qu’il n’est pas désarchivé.</div>' : '') +
      '<section class="card cl-head">' +
        '<div><h2 class="cl-title">' + esc(c.name) + '</h2><div class="cl-pills">' + typePill(c.type) + statusPill(c.status) + '</div></div>' +
        '<div class="cl-btns">' +
          '<a class="btn btn-ghost" href="#/clients/' + c.id + '/edit">' + icon('edit') + ' Modifier</a>' +
          (archived ? '' : '<a class="btn btn-primary" href="#/quotes/new?client=' + c.id + '">Nouveau devis</a>') +
          (tel ? '<a class="btn btn-ghost" href="tel:' + esc(tel) + '">Appeler</a>' : '') +
          (wa ? '<a class="btn btn-whatsapp" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">' + icon('message') + ' WhatsApp</a>' : '') +
          '<button type="button" class="btn btn-ghost" data-status="' + (archived ? 'actif' : 'archive') + '">' + (archived ? 'Désarchiver' : 'Archiver') + '</button>' +
        '</div>' +
      '</section>' +
      '<div class="cl-grid">' +
        '<section class="card cl-box"><h3>Coordonnées</h3><dl class="cl-dl">' +
          dd('Contact', esc(c.contact_name)) +
          dd('Téléphone', c.phone ? '<a href="tel:' + esc(tel) + '">' + esc(c.phone) + '</a>' : '') +
          dd('WhatsApp', wa ? '<a href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">' + esc(c.whatsapp) + '</a>' : '') +
          dd('E-mail', c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>' : '') +
          dd('Adresse', esc(c.address)) +
          dd('Ville', esc(c.city)) +
          dd('Pays', esc(c.country)) +
        '</dl></section>' +
        '<section class="card cl-box"><h3>Informations</h3><dl class="cl-dl">' +
          dd('IFU', esc(c.ifu)) +
          dd('Origine', origin) +
          dd('Créé le', esc(formatDate(c.created_at))) +
          dd('Créé par', esc(c.created_by_name)) +
          dd('Notes', esc(c.notes)) +
        '</dl></section>' +
      '</div>';
  }
  draw();
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-status]');
    if (!b || busy) return;
    const st = b.dataset.status;
    if (st === 'archive' && !(await confirmDialog('Archiver « ' + c.name + ' » ? Il disparaîtra de la liste par défaut, et on ne pourra plus lui créer de devis, contrat ou facture tant qu’il n’est pas désarchivé. Ses documents restent consultables.', 'Archiver'))) return;
    busy = true;
    try {
      await clientsApi.setStatus(id, st);
      c = await clientsApi.get(id);
      draw();
      toast(st === 'archive' ? 'Client archivé' : 'Client désarchivé');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  });
}

export async function renderClientForm(root, params) {
  const id = params && params[0];
  let c = { type: 'entreprise', name: '', contact_name: '', email: '', phone: '', whatsapp: '', address: '', city: '', country: 'Bénin', ifu: '', notes: '' };
  if (id) c = await clientsApi.get(id);
  const v = (k) => esc(c[k] || '');
  const input = (k, label, extra) => '<div class="field"><label for="f_' + k + '">' + label + '</label><input id="f_' + k + '" maxlength="150" value="' + v(k) + '" ' + (extra || '') + '></div>';
  root.innerHTML =
    crumb(id ? c.name : 'Nouveau client') +
    '<form id="clForm" class="card cl-form" novalidate>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="f_type">Type de client</label><select id="f_type">' +
          '<option value="entreprise"' + (c.type === 'entreprise' ? ' selected' : '') + '>Entreprise</option>' +
          '<option value="particulier"' + (c.type === 'particulier' ? ' selected' : '') + '>Particulier</option></select></div>' +
        '<div class="field"><label for="f_name" id="lbName">' + (c.type === 'particulier' ? 'Nom et prénom *' : 'Raison sociale *') + '</label><input id="f_name" maxlength="150" required value="' + v('name') + '"></div>' +
        input('contact_name', 'Personne de contact') +
        input('email', 'E-mail', 'type="email"') +
        input('phone', 'Téléphone', 'type="tel"') +
        input('whatsapp', 'WhatsApp', 'type="tel"') +
        input('city', 'Ville') +
        input('country', 'Pays') +
        '<div class="field field-full"><label for="f_address">Adresse</label><input id="f_address" maxlength="250" value="' + v('address') + '"></div>' +
        input('ifu', 'IFU (identifiant fiscal)') +
        '<div class="field field-full"><label for="f_notes">Notes</label><textarea id="f_notes" rows="4" maxlength="2000">' + v('notes') + '</textarea></div>' +
      '</div>' +
      '<div id="clDup"></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">' + (id ? 'Enregistrer' : 'Créer le client') + '</button>' +
      '<a class="btn btn-ghost" href="#/clients' + (id ? '/' + id : '') + '">Annuler</a></div>' +
    '</form>';
  const form = root.querySelector('#clForm');
  const val = (k) => form.querySelector('#f_' + k).value;
  form.querySelector('#f_type').addEventListener('change', (e) => {
    root.querySelector('#lbName').textContent = e.target.value === 'particulier' ? 'Nom et prénom *' : 'Raison sociale *';
  });
  // Alerte de doublon : informative, ne bloque jamais l'enregistrement.
  const dupBox = root.querySelector('#clDup');
  const checkDup = debounce(async () => {
    const d = { name: val('name'), email: val('email'), phone: val('phone'), whatsapp: val('whatsapp') };
    if (d.name.trim().length < 2 && !d.email.trim() && !d.phone.trim() && !d.whatsapp.trim()) { dupBox.innerHTML = ''; return; }
    try {
      const list = await clientsApi.duplicates(d, id);
      dupBox.innerHTML = list.length
        ? '<div class="cl-dup" role="status"><strong>Attention : un client semblable existe déjà.</strong><ul>' +
          list.map((x) => '<li><a href="#/clients/' + x.id + '">' + esc(x.name) + '</a>' + (x.status === 'archive' ? ' (archivé)' : '') + ' — ' + esc(x.reasons.join(', ')) + '</li>').join('') +
          '</ul><span>Vous pouvez quand même enregistrer.</span></div>'
        : '';
    } catch { dupBox.innerHTML = ''; }
  }, 400);
  ['name', 'email', 'phone', 'whatsapp'].forEach((k) => form.querySelector('#f_' + k).addEventListener('input', checkDup));
  if (id) checkDup();
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const body = {};
    FIELDS.forEach((k) => { body[k] = val(k); });
    if (!body.name.trim()) { toast('Le nom ou la raison sociale est obligatoire.', 'error'); return; }
    busy = true;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const r = id ? await clientsApi.update(id, body) : await clientsApi.create(body);
      toast(id ? 'Client modifié' : 'Client créé');
      location.hash = '#/clients/' + r.client.id;
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
    busy = false;
  });
}
