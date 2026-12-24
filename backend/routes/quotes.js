'use strict';
const express = require('express');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');
const nextNumber = require('../numbering');
const { notifyStaff } = require('../notify');
const router = express.Router();
router.use(auth);
// Admin et assistante uniquement.
router.use((req, res, next) => {
  if (req.user.role === 'admin' || req.user.role === 'assistante') return next();
  res.status(403).json({ error: 'Accès réservé à l’administration.' });
});

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const s = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const rid = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const p2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const fr = (d) => String(d).split('-').reverse().join('/');
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const disp = (q, t) => (q.status === 'envoye' && q.valid_until < t ? 'expire' : q.status);

function calcLine(l) {
  const ht = Math.round(l.quantity * l.unit_price * (1 - l.discount / 100));
  const tva = Math.round(ht * l.vat_rate / 100);
  return { ht, tva, ttc: ht + tva };
}

function parseItems(arr) {
  if (!Array.isArray(arr) || !arr.length) return { error: 'Ajoutez au moins une ligne au devis.' };
  if (arr.length > 60) return { error: 'Trop de lignes (60 maximum).' };
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const l = arr[i] || {};
    const n = 'Ligne ' + (i + 1) + ' : ';
    const description = s(l.description, 250);
    const quantity = Math.round(Number(l.quantity) * 100) / 100;
    const unit_price = Math.round(Number(l.unit_price));
    const discount = Number(l.discount == null || l.discount === '' ? 0 : l.discount);
    const vat_rate = Number(l.vat_rate == null || l.vat_rate === '' ? 18 : l.vat_rate);
    if (!description) return { error: n + 'la désignation est obligatoire.' };
    if (!(quantity > 0) || quantity > 1000000) return { error: n + 'quantité invalide.' };
    if (!Number.isFinite(unit_price) || unit_price < 0 || unit_price > 1e12) return { error: n + 'prix unitaire invalide.' };
    if (!(discount >= 0 && discount <= 100)) return { error: n + 'la remise doit être comprise entre 0 et 100 %.' };
    if (!(vat_rate >= 0 && vat_rate <= 100)) return { error: n + 'la TVA doit être comprise entre 0 et 100 %.' };
    items.push({ description, quantity, unit_price, discount, vat_rate });
  }
  return { items };
}

function parseBody(b) {
  b = b || {};
  const d = {
    client_id: rid(b.client_id),
    subject: s(b.subject, 200),
    issue_date: s(b.issue_date, 10),
    valid_until: s(b.valid_until, 10),
    notes: s(b.notes, 2000),
  };
  if (!d.client_id) return { error: 'Choisissez un client.' };
  if (!RE_DATE.test(d.issue_date)) return { error: 'Date d’émission invalide.' };
  if (!RE_DATE.test(d.valid_until)) return { error: 'Date de validité invalide.' };
  if (d.valid_until < d.issue_date) return { error: 'La validité ne peut pas précéder la date d’émission.' };
  const it = parseItems(b.items);
  if (it.error) return { error: it.error };
  d.items = it.items;
  return { d };
}

const getClient = (id) => db.prepare('SELECT id, name, status FROM clients WHERE id = ?').get(id);

function saveItems(qid, items) {
  db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(qid);
  const ins = db.prepare('INSERT INTO quote_items (quote_id, position, description, quantity, unit_price, discount, vat_rate, line_ht, line_tva, line_ttc) VALUES (?,?,?,?,?,?,?,?,?,?)');
  let ht = 0, tva = 0;
  items.forEach((l, i) => {
    const c = calcLine(l);
    ins.run(qid, i + 1, l.description, l.quantity, l.unit_price, l.discount, l.vat_rate, c.ht, c.tva, c.ttc);
    ht += c.ht; tva += c.tva;
  });
  db.prepare("UPDATE quotes SET total_ht = ?, total_tva = ?, total_ttc = ?, updated_at = datetime('now') WHERE id = ?").run(ht, tva, ht + tva, qid);
  return { ht, tva, ttc: ht + tva };
}

const hasTable = (n) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(n);
function linked(id) {
  const out = { contracts: 0, invoices: 0 };
  try { if (hasTable('contracts')) out.contracts = db.prepare('SELECT COUNT(*) AS n FROM contracts WHERE quote_id = ?').get(id).n; } catch { /* colonne absente */ }
  try { if (hasTable('invoices')) out.invoices = db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE quote_id = ?').get(id).n; } catch { /* colonne absente */ }
  return out;
}

function company() {
  const o = {};
  for (const k of ['name', 'address', 'phone', 'email', 'ifu', 'rccm']) {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get('company_' + k);
    o[k] = r && r.value ? r.value : 'À compléter';
  }
  return o;
}

function detail(id) {
  const q = db.prepare('SELECT qt.*, u.name AS created_by_name FROM quotes qt LEFT JOIN users u ON u.id = qt.created_by WHERE qt.id = ?').get(id);
  if (!q) return null;
  q.items = db.prepare('SELECT * FROM quote_items WHERE quote_id = ? ORDER BY position, id').all(id);
  q.client = db.prepare('SELECT id, name, type, contact_name, email, phone, address, city, country, ifu, status FROM clients WHERE id = ?').get(q.client_id);
  q.display_status = disp(q, today());
  q.linked = linked(id);
  q.company = company();
  return q;
}

// Liste : ?status=brouillon|envoye|expire|accepte|refuse|annule, ?q=texte
router.get('/', (req, res) => {
  const st = s(req.query.status, 20);
  const q = s(req.query.q, 80).toLowerCase();
  const t = today();
  let sql = 'SELECT qt.*, c.name AS client_name FROM quotes qt JOIN clients c ON c.id = qt.client_id WHERE 1 = 1';
  const args = [];
  if (st === 'expire') { sql += " AND qt.status = 'envoye' AND qt.valid_until < ?"; args.push(t); }
  else if (st === 'envoye') { sql += " AND qt.status = 'envoye' AND qt.valid_until >= ?"; args.push(t); }
  else if (['brouillon', 'accepte', 'refuse', 'annule'].includes(st)) { sql += ' AND qt.status = ?'; args.push(st); }
  const cid = rid(req.query.client);
  if (cid) { sql += ' AND qt.client_id = ?'; args.push(cid); }
  sql += ' ORDER BY qt.id DESC';
  let rows = db.prepare(sql).all(...args);
  if (q) rows = rows.filter((r) => [r.number, r.subject, r.client_name].join(' ').toLowerCase().includes(q));
  res.json(rows.map((r) => Object.assign(r, { display_status: disp(r, t) })));
});

router.get('/:id', (req, res) => {
  const q = detail(rid(req.params.id));
  if (!q) return res.status(404).json({ error: 'Devis introuvable.' });
  res.json(q);
});

router.post('/', (req, res) => {
  const v = parseBody(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  const cl = getClient(d.client_id);
  if (!cl) return res.status(400).json({ error: 'Client introuvable.' });
  if (cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant de créer un devis.' });
  if (d.valid_until < today()) return res.status(400).json({ error: 'La date de validité est déjà dépassée.' });
  const tx = db.transaction(() => {
    const number = nextNumber(db, 'DEV', new Date().getFullYear());
    const r = db.prepare('INSERT INTO quotes (number, client_id, subject, issue_date, valid_until, notes, created_by) VALUES (?,?,?,?,?,?,?)')
      .run(number, d.client_id, d.subject, d.issue_date, d.valid_until, d.notes, req.user.id);
    const id = Number(r.lastInsertRowid);
    const t = saveItems(id, d.items);
    return { id, number, ttc: t.ttc };
  });
  const out = tx.immediate();
  log(req.user, 'quote_create', 'quote', out.id, out.number, cl.name + ' - ' + money(out.ttc));
  res.status(201).json(detail(out.id));
});

router.put('/:id', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Devis introuvable.' });
  if (!['brouillon', 'envoye'].includes(cur.status)) return res.status(409).json({ error: 'Ce devis ne peut plus être modifié.' });
  const v = parseBody(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  if (d.client_id !== cur.client_id) {
    if (cur.status === 'envoye') return res.status(400).json({ error: 'Le client d’un devis envoyé ne peut pas être changé.' });
    const cl = getClient(d.client_id);
    if (!cl) return res.status(400).json({ error: 'Client introuvable.' });
    if (cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant de lui attribuer un devis.' });
  }
  if (d.valid_until !== cur.valid_until && d.valid_until < today()) return res.status(400).json({ error: 'La nouvelle date de validité est déjà dépassée.' });
  const tx = db.transaction(() => {
    db.prepare("UPDATE quotes SET client_id = ?, subject = ?, issue_date = ?, valid_until = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
      .run(d.client_id, d.subject, d.issue_date, d.valid_until, d.notes, id);
    return saveItems(id, d.items);
  });
  const t = tx.immediate();
  const ch = [];
  if (t.ttc !== cur.total_ttc) ch.push('Montant TTC : ' + money(cur.total_ttc) + ' → ' + money(t.ttc));
  if (d.valid_until !== cur.valid_until) ch.push('Validité : ' + fr(cur.valid_until) + ' → ' + fr(d.valid_until));
  if (d.client_id !== cur.client_id) ch.push('Client modifié');
  if (d.subject !== cur.subject) ch.push('Objet modifié');
  log(req.user, 'quote_update', 'quote', id, cur.number, (ch.join(' ; ') || 'Lignes ou notes modifiées') + ' (statut : ' + cur.status + ')');
  res.json(detail(id));
});

// Changement de statut : { status: 'envoye' | 'accepte' | 'refuse' | 'annule', reason }
router.post('/:id/status', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Devis introuvable.' });
  const to = req.body && req.body.status;
  const t = today();
  if (to === 'envoye') {
    if (cur.status !== 'brouillon') return res.status(409).json({ error: 'Seul un brouillon peut être marqué comme envoyé.' });
    const cl = getClient(cur.client_id);
    if (cl && cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant d’envoyer ce devis.' });
    if (cur.valid_until < t) return res.status(400).json({ error: 'La date de validité est dépassée : prolongez-la avant l’envoi.' });
    db.prepare("UPDATE quotes SET status = 'envoye', updated_at = datetime('now') WHERE id = ?").run(id);
    log(req.user, 'quote_send', 'quote', id, cur.number, money(cur.total_ttc));
  } else if (to === 'accepte' || to === 'refuse') {
    if (cur.status !== 'envoye') return res.status(409).json({ error: 'Seul un devis envoyé peut être accepté ou refusé.' });
    if (to === 'accepte' && cur.valid_until < t) return res.status(400).json({ error: 'Ce devis a expiré le ' + fr(cur.valid_until) + '. Prolongez sa validité (Modifier) avant de l’accepter.' });
    db.prepare("UPDATE quotes SET status = ?, updated_at = datetime('now') WHERE id = ?").run(to, id);
    log(req.user, to === 'accepte' ? 'quote_accept' : 'quote_refuse', 'quote', id, cur.number, money(cur.total_ttc));
    if (to === 'accepte') {
      try { notifyStaff('Devis ' + cur.number + ' accepté : prêt pour contrat/facture', '#/quotes/' + id, null, req.user.id); } catch (e) { /* non bloquant */ }
    }
  } else if (to === 'annule') {
    const reason = s(req.body.reason, 300);
    if (!reason) return res.status(400).json({ error: 'Indiquez le motif de l’annulation.' });
    if (!['brouillon', 'envoye', 'accepte'].includes(cur.status)) return res.status(409).json({ error: 'Ce devis ne peut plus être annulé.' });
    if (cur.status === 'accepte') {
      const l = linked(id);
      if (l.contracts + l.invoices > 0) return res.status(409).json({ error: 'Ce devis a un contrat ou une facture liés : il ne peut plus être annulé.' });
    }
    db.prepare("UPDATE quotes SET status = 'annule', cancel_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, id);
    log(req.user, 'quote_cancel', 'quote', id, cur.number, 'Motif : ' + reason);
  } else {
    return res.status(400).json({ error: 'Statut invalide.' });
  }
  res.json(detail(id));
});

// Suppression : administrateur seulement, tous statuts. Détache les contrats/factures liés. Le numéro n'est jamais réutilisé.
router.delete('/:id', adminOnly, (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Devis introuvable.' });
  const l = linked(id);
  db.transaction(() => {
    if (hasTable('contracts')) db.prepare('UPDATE contracts SET quote_id = NULL WHERE quote_id = ?').run(id);
    if (hasTable('invoices')) db.prepare('UPDATE invoices SET quote_id = NULL WHERE quote_id = ?').run(id);
    db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(id);
    db.prepare('DELETE FROM quotes WHERE id = ?').run(id);
  })();
  const det = (l.contracts || l.invoices)
    ? ' - documents liés détachés (' + (l.contracts ? l.contracts + ' contrat(s)' : '') + (l.contracts && l.invoices ? ', ' : '') + (l.invoices ? l.invoices + ' facture(s)' : '') + ')'
    : '';
  log(req.user, 'quote_delete', 'quote', id, cur.number, 'Supprimé (statut : ' + cur.status + ')' + det);
  res.json({ ok: true });
});


// Suppression groupée : administrateur seulement, tous statuts, détache les documents liés
router.post('/bulk', adminOnly, (req, res) => {
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) return res.status(400).json({ error: 'Aucun devis sélectionné.' });
  const deleted = [], skipped = [];
  db.transaction(() => {
    for (const id of ids) {
      const cur = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
      if (!cur) { skipped.push({ id, reason: 'introuvable' }); continue; }
      const l = linked(id);
      if (hasTable('contracts')) db.prepare('UPDATE contracts SET quote_id = NULL WHERE quote_id = ?').run(id);
      if (hasTable('invoices')) db.prepare('UPDATE invoices SET quote_id = NULL WHERE quote_id = ?').run(id);
      db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(id);
      db.prepare('DELETE FROM quotes WHERE id = ?').run(id);
      deleted.push({ id, number: cur.number, status: cur.status });
      log(req.user, 'quote_delete', 'quote', id, cur.number, 'Suppression groupée' + (l.contracts || l.invoices ? ' - documents liés détachés' : ''));
    }
  })();
  res.json({ ok: true, deleted: deleted.length, skipped: skipped.length, skipped_details: skipped });
});

module.exports = router;
