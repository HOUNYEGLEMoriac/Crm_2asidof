'use strict';
const express = require('express');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');
const nextNumber = require('../numbering');
const company = require('../company');
const { calcLine, parseItems, totals } = require('../lines');
const { today, addDays, fr } = require('../dates');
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
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const METHODS = { especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile Money', cheque: 'Chèque' };
const lab = (i) => i.number || 'Brouillon #' + i.id;

// Erreur métier : renvoyée telle quelle au client, annule la transaction en cours
class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const h = (fn) => (req, res) => {
  try { return fn(req, res); } catch (e) {
    if (e instanceof Fail) return res.status(e.code).json({ error: e.message });
    throw e;
  }
};

const paidOf = (id) => db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE invoice_id = ?').get(id).n;
const billedOf = (qid, exceptId) => db.prepare("SELECT COALESCE(SUM(total_ttc), 0) AS n FROM invoices WHERE quote_id = ? AND status = 'emise' AND id <> ?").get(qid, exceptId || 0).n;
const clientRow = (id) => db.prepare('SELECT id, name, status FROM clients WHERE id = ?').get(id);
// Statut affiché, calculé (jamais stocké)
function disp(i, paid, t) {
  if (i.status === 'brouillon') return 'brouillon';
  if (i.status === 'annulee') return i.number ? 'annulee' : 'brouillon_annule';
  if (paid >= i.total_ttc) return 'payee';
  if (i.due_date < t) return 'en_retard';
  if (paid > 0) return 'partielle';
  return 'emise';
}
function saveItems(id, items) {
  db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
  const ins = db.prepare('INSERT INTO invoice_items (invoice_id, position, description, quantity, unit_price, discount, vat_rate, line_ht, line_tva, line_ttc) VALUES (?,?,?,?,?,?,?,?,?,?)');
  items.forEach((l, i) => { const c = calcLine(l); ins.run(id, i + 1, l.description, l.quantity, l.unit_price, l.discount, l.vat_rate, c.ht, c.tva, c.ttc); });
  const t = totals(items);
  db.prepare("UPDATE invoices SET total_ht = ?, total_tva = ?, total_ttc = ?, updated_at = datetime('now') WHERE id = ?").run(t.ht, t.tva, t.ttc, id);
  return t;
}
function parseBody(b) {
  b = b || {};
  const d = { client_id: rid(b.client_id), subject: s(b.subject, 200), due_date: s(b.due_date, 10), notes: s(b.notes, 2000) };
  if (!d.client_id) throw new Fail(400, 'Choisissez un client.');
  if (!RE_DATE.test(d.due_date)) throw new Fail(400, 'Date d’échéance invalide.');
  const it = parseItems(b.items, 'à la facture');
  if (it.error) throw new Fail(400, it.error);
  d.items = it.items;
  return d;
}

function detail(id) {
  const i = db.prepare('SELECT i.*, u.name AS created_by_name, q.number AS quote_number, q.total_ttc AS quote_ttc FROM invoices i LEFT JOIN users u ON u.id = i.created_by LEFT JOIN quotes q ON q.id = i.quote_id WHERE i.id = ?').get(id);
  if (!i) return null;
  i.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position, id').all(id);
  i.payments = db.prepare('SELECT p.*, u.name AS created_by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.invoice_id = ? ORDER BY p.paid_at, p.id').all(id);
  i.paid = paidOf(id);
  i.balance = i.status === 'emise' ? i.total_ttc - i.paid : 0;
  i.display_status = disp(i, i.paid, today());
  const live = db.prepare('SELECT id, name, type, contact_name, email, phone, address, city, country, ifu, status FROM clients WHERE id = ?').get(i.client_id);
  i.client_archived = !!(live && live.status === 'archive');
  if (i.snap_client) { i.client = JSON.parse(i.snap_client); i.company = JSON.parse(i.snap_company || '{}'); i.snapshot = true; }
  else { i.client = live; i.company = company(); i.snapshot = false; }
  delete i.snap_client; delete i.snap_company;
  if (i.quote_id) { i.quote_billed = billedOf(i.quote_id, 0); i.quote_remaining = i.quote_ttc - i.quote_billed; }
  return i;
}

// Liste : ?status=brouillon|emise|partielle|payee|en_retard|annulee, ?q=texte, ?client=id, ?quote=id
// Réponse : { rows, totals } ; les totaux ne comptent que les factures émises (filtre de statut ignoré)
router.get('/', h((req, res) => {
  const st = s(req.query.status, 20);
  const q = s(req.query.q, 80).toLowerCase();
  const t = today();
  let sql = 'SELECT i.*, c.name AS client_name, qt.number AS quote_number, (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.invoice_id = i.id) AS paid FROM invoices i JOIN clients c ON c.id = i.client_id LEFT JOIN quotes qt ON qt.id = i.quote_id WHERE 1 = 1';
  const args = [];
  const cid = rid(req.query.client);
  if (cid) { sql += ' AND i.client_id = ?'; args.push(cid); }
  const qid = rid(req.query.quote);
  if (qid) { sql += ' AND i.quote_id = ?'; args.push(qid); }
  sql += ' ORDER BY i.id DESC';
  let rows = db.prepare(sql).all(...args);
  rows.forEach((r) => { r.display_status = disp(r, r.paid, t); r.balance = r.status === 'emise' ? r.total_ttc - r.paid : 0; });
  if (q) rows = rows.filter((r) => [r.number || '', r.subject, r.client_name, r.quote_number || ''].join(' ').toLowerCase().includes(q));
  const tot = { billed: 0, collected: 0, rest: 0, late: 0, late_count: 0 };
  rows.forEach((r) => {
    if (r.status !== 'emise') return;
    tot.billed += r.total_ttc; tot.collected += r.paid;
    if (r.display_status === 'en_retard') { tot.late += r.balance; tot.late_count += 1; }
  });
  tot.rest = tot.billed - tot.collected;
  if (st === 'annulee') rows = rows.filter((r) => r.display_status === 'annulee' || r.display_status === 'brouillon_annule');
  else if (st) rows = rows.filter((r) => r.display_status === st);
  res.json({ rows, totals: tot });
}));

// Tous les paiements reçus : ?q=texte, ?method=, ?from=AAAA-MM-JJ, ?to=AAAA-MM-JJ
router.get('/payments', h((req, res) => {
  const q = s(req.query.q, 80).toLowerCase();
  const m = s(req.query.method, 20);
  const from = s(req.query.from, 10);
  const to = s(req.query.to, 10);
  let sql = 'SELECT p.*, i.number AS invoice_number, i.client_id, c.name AS client_name FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN clients c ON c.id = i.client_id WHERE 1 = 1';
  const args = [];
  if (METHODS[m]) { sql += ' AND p.method = ?'; args.push(m); }
  if (RE_DATE.test(from)) { sql += ' AND p.paid_at >= ?'; args.push(from); }
  if (RE_DATE.test(to)) { sql += ' AND p.paid_at <= ?'; args.push(to); }
  sql += ' ORDER BY p.paid_at DESC, p.id DESC';
  let rows = db.prepare(sql).all(...args);
  if (q) rows = rows.filter((r) => [r.invoice_number || '', r.client_name, r.reference].join(' ').toLowerCase().includes(q));
  res.json({ rows, total: rows.reduce((a, r) => a + r.amount, 0) });
}));

// Création d'un brouillon depuis un devis ACCEPTÉ (plusieurs factures possibles : acomptes)
router.post('/from-quote/:qid', h((req, res) => {
  const qid = rid(req.params.qid);
  const q = db.prepare('SELECT * FROM quotes WHERE id = ?').get(qid);
  if (!q) throw new Fail(404, 'Devis introuvable.');
  if (q.status !== 'accepte') throw new Fail(409, 'Seul un devis accepté peut donner lieu à une facture.');
  const cl = clientRow(q.client_id);
  if (!cl) throw new Fail(400, 'Client introuvable.');
  if (cl.status === 'archive') throw new Fail(400, 'Ce client est archivé : désarchivez-le avant de créer une facture.');
  const items = db.prepare('SELECT description, quantity, unit_price, discount, vat_rate FROM quote_items WHERE quote_id = ? ORDER BY position, id').all(qid);
  if (!items.length) throw new Fail(400, 'Ce devis n’a aucune ligne.');
  const id = db.transaction(() => {
    const r = db.prepare('INSERT INTO invoices (client_id, quote_id, subject, due_date, notes, created_by) VALUES (?,?,?,?,?,?)')
      .run(q.client_id, qid, q.subject || ('Facture issue du devis ' + q.number), addDays(today(), 30), q.notes || '', req.user.id);
    const nid = Number(r.lastInsertRowid);
    saveItems(nid, items);
    return nid;
  })();
  const inv = detail(id);
  log(req.user, 'invoice_create', 'invoice', id, lab(inv), cl.name + ' - depuis le devis ' + q.number + ' - ' + money(inv.total_ttc));
  res.status(201).json(inv);
}));

router.get('/:id', h((req, res) => {
  const i = detail(rid(req.params.id));
  if (!i) throw new Fail(404, 'Facture introuvable.');
  res.json(i);
}));

// Création manuelle d'un brouillon (sans devis lié)
router.post('/', h((req, res) => {
  const d = parseBody(req.body);
  const cl = clientRow(d.client_id);
  if (!cl) throw new Fail(400, 'Client introuvable.');
  if (cl.status === 'archive') throw new Fail(400, 'Ce client est archivé : désarchivez-le avant de créer une facture.');
  const id = db.transaction(() => {
    const r = db.prepare('INSERT INTO invoices (client_id, subject, due_date, notes, created_by) VALUES (?,?,?,?,?)').run(d.client_id, d.subject, d.due_date, d.notes, req.user.id);
    const nid = Number(r.lastInsertRowid);
    saveItems(nid, d.items);
    return nid;
  })();
  const inv = detail(id);
  log(req.user, 'invoice_create', 'invoice', id, lab(inv), cl.name + ' - ' + money(inv.total_ttc));
  res.status(201).json(inv);
}));

// Modification : brouillon uniquement (une facture émise est figée)
router.put('/:id', h((req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  if (!cur) throw new Fail(404, 'Facture introuvable.');
  if (cur.status !== 'brouillon') throw new Fail(409, 'Seul un brouillon peut être modifié : une facture émise est figée.');
  const d = parseBody(req.body);
  if (d.client_id !== cur.client_id) {
    if (cur.quote_id) throw new Fail(400, 'Cette facture est liée à un devis : son client ne peut pas être changé.');
    const cl = clientRow(d.client_id);
    if (!cl) throw new Fail(400, 'Client introuvable.');
    if (cl.status === 'archive') throw new Fail(400, 'Ce client est archivé : désarchivez-le avant de lui attribuer une facture.');
  }
  const t = db.transaction(() => {
    db.prepare("UPDATE invoices SET client_id = ?, subject = ?, due_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").run(d.client_id, d.subject, d.due_date, d.notes, id);
    return saveItems(id, d.items);
  })();
  const ch = [];
  if (t.ttc !== cur.total_ttc) ch.push('Montant TTC : ' + money(cur.total_ttc) + ' → ' + money(t.ttc));
  if (d.due_date !== cur.due_date) ch.push('Échéance : ' + fr(cur.due_date) + ' → ' + fr(d.due_date));
  if (d.client_id !== cur.client_id) ch.push('Client modifié');
  if (d.subject !== cur.subject) ch.push('Objet modifié');
  log(req.user, 'invoice_update', 'invoice', id, lab(cur), (ch.join(' ; ') || 'Lignes ou notes modifiées') + ' (brouillon)');
  res.json(detail(id));
}));

// Émission : attribue le numéro (sans trou), fixe la date, copie client et société, vérifie le plafond du devis
router.post('/:id/issue', h((req, res) => {
  const id = rid(req.params.id);
  const t = today();
  const out = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!cur) throw new Fail(404, 'Facture introuvable.');
    if (cur.status !== 'brouillon') throw new Fail(409, 'Seul un brouillon peut être émis.');
    const cl = db.prepare('SELECT * FROM clients WHERE id = ?').get(cur.client_id);
    if (!cl) throw new Fail(400, 'Client introuvable.');
    if (cl.status === 'archive') throw new Fail(400, 'Ce client est archivé : désarchivez-le avant d’émettre cette facture.');
    if (!(cur.total_ttc > 0)) throw new Fail(400, 'Le montant de la facture doit être supérieur à 0.');
    if (cur.due_date < t) throw new Fail(400, 'La date d’échéance est dépassée : corrigez-la (Modifier) avant l’émission.');
    if (cur.quote_id) {
      const q = db.prepare('SELECT number, status, total_ttc FROM quotes WHERE id = ?').get(cur.quote_id);
      if (!q || q.status !== 'accepte') throw new Fail(409, 'Le devis lié n’est plus accepté.');
      const billed = billedOf(cur.quote_id, id);
      if (billed + cur.total_ttc > q.total_ttc) throw new Fail(409, 'Plafond du devis ' + q.number + ' dépassé. Reste à facturer : ' + money(Math.max(0, q.total_ttc - billed)) + ' (devis ' + money(q.total_ttc) + ', déjà facturé ' + money(billed) + ').');
    }
    const number = nextNumber(db, 'FAC', Number(t.slice(0, 4)));
    const snapC = { id: cl.id, name: cl.name, type: cl.type, contact_name: cl.contact_name, email: cl.email, phone: cl.phone, address: cl.address, city: cl.city, country: cl.country, ifu: cl.ifu };
    const verifyCode = require('crypto').randomBytes(16).toString('hex');
    db.prepare("UPDATE invoices SET number = ?, status = 'emise', issue_date = ?, snap_client = ?, snap_company = ?, verify_code = ?, updated_at = datetime('now') WHERE id = ?")
      .run(number, t, JSON.stringify(snapC), JSON.stringify(company()), verifyCode, id);
    return { number, ttc: cur.total_ttc, client: cl.name, due: cur.due_date };
  }).immediate();
  log(req.user, 'invoice_issue', 'invoice', id, out.number, out.client + ' - ' + money(out.ttc) + ' - échéance ' + fr(out.due));
  res.json(detail(id));
}));

// Annulation avec motif : brouillon (sans numéro) ou facture émise SANS paiement
router.post('/:id/cancel', h((req, res) => {
  const id = rid(req.params.id);
  const reason = s(req.body && req.body.reason, 300);
  if (!reason) throw new Fail(400, 'Indiquez le motif de l’annulation.');
  const cur = db.transaction(() => {
    const c = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!c) throw new Fail(404, 'Facture introuvable.');
    if (!['brouillon', 'emise'].includes(c.status)) throw new Fail(409, 'Cette facture ne peut plus être annulée.');
    if (c.status === 'emise' && paidOf(id) > 0) throw new Fail(409, 'Cette facture a des paiements enregistrés : elle ne peut pas être annulée.');
    db.prepare("UPDATE invoices SET status = 'annulee', cancel_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, id);
    return c;
  }).immediate();
  log(req.user, 'invoice_cancel', 'invoice', id, lab(cur), 'Motif : ' + reason + (cur.number ? '' : ' (brouillon sans numéro)'));
  res.json(detail(id));
}));

// Enregistrement d'un paiement (facture émise uniquement)
router.post('/:id/payments', h((req, res) => {
  const id = rid(req.params.id);
  const b = req.body || {};
  const t = today();
  const amount = Number(b.amount);
  const paid_at = s(b.paid_at, 10);
  const method = s(b.method, 20);
  const reference = s(b.reference, 100);
  if (!Number.isInteger(amount) || amount <= 0) throw new Fail(400, 'Le montant doit être un nombre entier de FCFA, supérieur à 0.');
  if (!RE_DATE.test(paid_at)) throw new Fail(400, 'Date de paiement invalide.');
  if (paid_at > t) throw new Fail(400, 'La date de paiement ne peut pas être dans le futur.');
  if (!METHODS[method]) throw new Fail(400, 'Mode de paiement invalide.');
  const out = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!cur) throw new Fail(404, 'Facture introuvable.');
    if (cur.status === 'annulee') throw new Fail(409, 'Cette facture est annulée : aucun paiement ne peut être enregistré.');
    if (cur.status !== 'emise') throw new Fail(409, 'Émettez la facture avant d’enregistrer un paiement.');
    if (paid_at < cur.issue_date) throw new Fail(400, 'La date de paiement ne peut pas précéder la date d’émission (' + fr(cur.issue_date) + ').');
    const paid = paidOf(id);
    const balance = cur.total_ttc - paid;
    if (balance <= 0) throw new Fail(409, 'Cette facture est déjà entièrement payée.');
    if (amount > balance) throw new Fail(400, 'Le paiement dépasse le solde restant (' + money(balance) + ').');
    db.prepare('INSERT INTO payments (invoice_id, paid_at, amount, method, reference, created_by) VALUES (?,?,?,?,?,?)').run(id, paid_at, amount, method, reference, req.user.id);
    return { cur, before: disp(cur, paid, t), after: disp(cur, paid + amount, t), left: balance - amount };
  }).immediate();
  log(req.user, 'payment_add', 'invoice', id, out.cur.number, money(amount) + ' - ' + METHODS[method] + (reference ? ' (réf. ' + reference + ')' : '') + ' - reste ' + money(out.left) + ' - statut : ' + out.before + ' → ' + out.after);
  try { notifyStaff('Paiement de ' + money(amount) + ' sur ' + out.cur.number + ' - reste ' + money(out.left), '#/invoices/' + id, null, req.user.id); } catch (e) { /* non bloquant */ }
  res.status(201).json(detail(id));
}));

// Suppression d'un paiement erroné : administrateur seulement ; le solde et le statut sont recalculés
router.delete('/:id/payments/:pid', adminOnly, h((req, res) => {
  const id = rid(req.params.id);
  const pid = rid(req.params.pid);
  const t = today();
  const out = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!cur) throw new Fail(404, 'Facture introuvable.');
    const p = db.prepare('SELECT * FROM payments WHERE id = ? AND invoice_id = ?').get(pid, id);
    if (!p) throw new Fail(404, 'Paiement introuvable.');
    const paid = paidOf(id);
    db.prepare('DELETE FROM payments WHERE id = ?').run(pid);
    return { cur, p, before: disp(cur, paid, t), after: disp(cur, paid - p.amount, t) };
  }).immediate();
  log(req.user, 'payment_delete', 'invoice', id, out.cur.number, 'Paiement de ' + money(out.p.amount) + ' du ' + fr(out.p.paid_at) + ' (' + METHODS[out.p.method] + ') supprimé - statut : ' + out.before + ' → ' + out.after);
  res.json(detail(id));
}));

// Suppression : administrateur seulement, brouillon seulement (sans numéro, donc sans trou de numérotation)
router.delete('/:id', adminOnly, h((req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  if (!cur) throw new Fail(404, 'Facture introuvable.');
  if (cur.status !== 'brouillon') throw new Fail(409, 'Seul un brouillon peut être supprimé : une facture émise s’annule.');
  db.transaction(() => {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
    db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
  })();
  log(req.user, 'invoice_delete', 'invoice', id, lab(cur), 'Brouillon supprimé');
  res.json({ ok: true });
}));


// Suppression groupée : administrateur seulement, brouillons non numérotés uniquement
router.post('/bulk', adminOnly, h((req, res) => {
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) throw new Fail(400, 'Aucune facture sélectionnée.');
  const deleted = [], skipped = [];
  db.transaction(() => {
    for (const id of ids) {
      const cur = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
      if (!cur) { skipped.push({ id, reason: 'introuvable' }); continue; }
      const deletable = cur.status === 'brouillon' || (cur.status === 'annulee' && !cur.number);
      if (!deletable) {
        skipped.push({ id, number: cur.number, status: cur.status, reason: cur.number ? 'facture émise (numérotée)' : 'statut non supprimable' });
        continue;
      }
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
      deleted.push({ id, number: cur.number, status: cur.status });
      log(req.user, 'invoice_delete', 'invoice', id, lab(cur), 'Suppression groupée');
    }
  })();
  res.json({ ok: true, deleted: deleted.length, skipped: skipped.length, skipped_details: skipped });
}));

module.exports = router;
