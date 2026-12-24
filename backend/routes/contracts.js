'use strict';
const express = require('express');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');
const nextNumber = require('../numbering');
const company = require('../company');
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
const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const today = () => iso(new Date());
const fr = (d) => String(d).split('-').reverse().join('/');
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
// Un an moins un jour à partir d'une date AAAA-MM-JJ
const plusYear = (d) => {
  const a = d.split('-').map(Number);
  const dt = new Date(a[0] + 1, a[1] - 1, a[2]);
  dt.setDate(dt.getDate() - 1);
  return iso(dt);
};
// « échu » est calculé, jamais stocké : contrat actif dont la date de fin est dépassée
const disp = (c, t) => (c.status === 'actif' && c.end_date < t ? 'echu' : c.status);
const getClient = (id) => db.prepare('SELECT id, name, status FROM clients WHERE id = ?').get(id);

function parseBody(b) {
  b = b || {};
  const d = {
    client_id: rid(b.client_id),
    subject: s(b.subject, 200),
    start_date: s(b.start_date, 10),
    end_date: s(b.end_date, 10),
    amount: Math.round(Number(b.amount)),
    clauses: s(b.clauses, 10000),
  };
  if (!d.client_id) return { error: 'Choisissez un client.' };
  if (!d.subject) return { error: 'L’objet du contrat est obligatoire.' };
  if (!RE_DATE.test(d.start_date)) return { error: 'Date de début invalide.' };
  if (!RE_DATE.test(d.end_date)) return { error: 'Date de fin invalide.' };
  if (d.end_date < d.start_date) return { error: 'La date de fin ne peut pas précéder la date de début.' };
  if (!Number.isFinite(d.amount) || d.amount < 0 || d.amount > 1e12) return { error: 'Montant invalide.' };
  return { d };
}

function detail(id) {
  const c = db.prepare('SELECT ct.*, u.name AS created_by_name, q.number AS quote_number, q.total_ttc AS quote_ttc FROM contracts ct LEFT JOIN users u ON u.id = ct.created_by LEFT JOIN quotes q ON q.id = ct.quote_id WHERE ct.id = ?').get(id);
  if (!c) return null;
  c.client = db.prepare('SELECT id, name, type, contact_name, email, phone, address, city, country, ifu, status FROM clients WHERE id = ?').get(c.client_id);
  c.display_status = disp(c, today());
  c.company = company();
  return c;
}

// Liste : ?status=brouillon|actif|echu|termine|resilie, ?q=texte, ?client=id
router.get('/', (req, res) => {
  const st = s(req.query.status, 20);
  const q = s(req.query.q, 80).toLowerCase();
  const t = today();
  let sql = 'SELECT ct.*, c.name AS client_name, qt.number AS quote_number FROM contracts ct JOIN clients c ON c.id = ct.client_id LEFT JOIN quotes qt ON qt.id = ct.quote_id WHERE 1 = 1';
  const args = [];
  if (st === 'echu') { sql += " AND ct.status = 'actif' AND ct.end_date < ?"; args.push(t); }
  else if (st === 'actif') { sql += " AND ct.status = 'actif' AND ct.end_date >= ?"; args.push(t); }
  else if (['brouillon', 'termine', 'resilie', 'annule'].includes(st)) { sql += ' AND ct.status = ?'; args.push(st); }
  const cid = rid(req.query.client);
  if (cid) { sql += ' AND ct.client_id = ?'; args.push(cid); }
  const qid = rid(req.query.quote);
  if (qid) { sql += ' AND ct.quote_id = ?'; args.push(qid); }
  sql += ' ORDER BY ct.id DESC';
  let rows = db.prepare(sql).all(...args);
  if (q) rows = rows.filter((r) => [r.number, r.subject, r.client_name, r.quote_number || ''].join(' ').toLowerCase().includes(q));
  res.json(rows.map((r) => Object.assign(r, { display_status: disp(r, t) })));
});

// Création d'un brouillon depuis un devis ACCEPTÉ (un seul contrat par devis)
router.post('/from-quote/:qid', (req, res) => {
  const qid = rid(req.params.qid);
  const q = db.prepare('SELECT * FROM quotes WHERE id = ?').get(qid);
  if (!q) return res.status(404).json({ error: 'Devis introuvable.' });
  if (q.status !== 'accepte') return res.status(409).json({ error: 'Seul un devis accepté peut donner lieu à un contrat.' });
  const cl = getClient(q.client_id);
  if (!cl) return res.status(400).json({ error: 'Client introuvable.' });
  if (cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant de créer un contrat.' });
  const ex = db.prepare('SELECT id, number, status FROM contracts WHERE quote_id = ?').get(qid);
  if (ex) return res.status(409).json({ error: 'Un contrat existe déjà pour ce devis : ' + ex.number + (ex.status === 'annule' ? ' (annulé)' : '') + '.', contract_id: ex.id });
  const start = today();
  const end = plusYear(start);
  const subject = q.subject || ('Contrat issu du devis ' + q.number);
  const tx = db.transaction(() => {
    const number = nextNumber(db, 'CTR', new Date().getFullYear());
    const r = db.prepare('INSERT INTO contracts (number, client_id, quote_id, subject, start_date, end_date, amount, clauses, created_by) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(number, q.client_id, qid, subject, start, end, q.total_ttc, q.notes || '', req.user.id);
    return { id: Number(r.lastInsertRowid), number };
  });
  const out = tx.immediate();
  log(req.user, 'contract_create', 'contract', out.id, out.number, cl.name + ' - depuis le devis ' + q.number + ' - ' + money(q.total_ttc));
  res.status(201).json(detail(out.id));
});

router.get('/:id', (req, res) => {
  const c = detail(rid(req.params.id));
  if (!c) return res.status(404).json({ error: 'Contrat introuvable.' });
  res.json(c);
});

// Création manuelle (sans devis lié)
router.post('/', (req, res) => {
  const v = parseBody(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  const cl = getClient(d.client_id);
  if (!cl) return res.status(400).json({ error: 'Client introuvable.' });
  if (cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant de créer un contrat.' });
  const tx = db.transaction(() => {
    const number = nextNumber(db, 'CTR', new Date().getFullYear());
    const r = db.prepare('INSERT INTO contracts (number, client_id, subject, start_date, end_date, amount, clauses, created_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(number, d.client_id, d.subject, d.start_date, d.end_date, d.amount, d.clauses, req.user.id);
    return { id: Number(r.lastInsertRowid), number };
  });
  const out = tx.immediate();
  log(req.user, 'contract_create', 'contract', out.id, out.number, cl.name + ' - ' + money(d.amount));
  res.status(201).json(detail(out.id));
});

// Modification : brouillon ou actif. Anciennes et nouvelles valeurs tracées dans le journal.
router.put('/:id', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM contracts WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Contrat introuvable.' });
  if (!['brouillon', 'actif'].includes(cur.status)) return res.status(409).json({ error: 'Ce contrat ne peut plus être modifié.' });
  const v = parseBody(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  const oldCl = getClient(cur.client_id);
  let newCl = oldCl;
  if (d.client_id !== cur.client_id) {
    if (cur.status === 'actif') return res.status(400).json({ error: 'Le client d’un contrat actif ne peut pas être changé.' });
    if (cur.quote_id) return res.status(400).json({ error: 'Ce contrat est lié à un devis : son client ne peut pas être changé.' });
    newCl = getClient(d.client_id);
    if (!newCl) return res.status(400).json({ error: 'Client introuvable.' });
    if (newCl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant de lui attribuer un contrat.' });
  }
  db.prepare("UPDATE contracts SET client_id = ?, subject = ?, start_date = ?, end_date = ?, amount = ?, clauses = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.client_id, d.subject, d.start_date, d.end_date, d.amount, d.clauses, id);
  const ch = [];
  if (d.client_id !== cur.client_id) ch.push('Client : ' + (oldCl ? oldCl.name : '?') + ' → ' + newCl.name);
  if (d.subject !== cur.subject) ch.push('Objet : « ' + cur.subject + ' » → « ' + d.subject + ' »');
  if (d.start_date !== cur.start_date) ch.push('Début : ' + fr(cur.start_date) + ' → ' + fr(d.start_date));
  if (d.end_date !== cur.end_date) ch.push('Fin : ' + fr(cur.end_date) + ' → ' + fr(d.end_date));
  if (d.amount !== cur.amount) ch.push('Montant : ' + money(cur.amount) + ' → ' + money(d.amount));
  if (d.clauses !== cur.clauses) ch.push('Clauses modifiées');
  log(req.user, 'contract_update', 'contract', id, cur.number, (ch.join(' ; ') || 'Aucun changement de valeur') + ' (statut : ' + cur.status + ')');
  res.json(detail(id));
});

// Changement de statut : { status: 'actif' | 'termine' | 'resilie', reason }
router.post('/:id/status', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM contracts WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Contrat introuvable.' });
  const to = req.body && req.body.status;
  if (to === 'actif') {
    if (cur.status !== 'brouillon') return res.status(409).json({ error: 'Seul un brouillon peut être activé.' });
    const cl = getClient(cur.client_id);
    if (cl && cl.status === 'archive') return res.status(400).json({ error: 'Ce client est archivé : désarchivez-le avant d’activer ce contrat.' });
    if (cur.end_date < today()) return res.status(400).json({ error: 'La date de fin est dépassée : corrigez-la (Modifier) avant d’activer le contrat.' });
    db.prepare("UPDATE contracts SET status = 'actif', updated_at = datetime('now') WHERE id = ?").run(id);
    log(req.user, 'contract_activate', 'contract', id, cur.number, money(cur.amount) + ' - du ' + fr(cur.start_date) + ' au ' + fr(cur.end_date));
  } else if (to === 'termine') {
    if (cur.status !== 'actif') return res.status(409).json({ error: 'Seul un contrat actif peut être terminé.' });
    db.prepare("UPDATE contracts SET status = 'termine', updated_at = datetime('now') WHERE id = ?").run(id);
    log(req.user, 'contract_end', 'contract', id, cur.number, 'Contrat terminé');
  } else if (to === 'resilie') {
    const reason = s(req.body.reason, 300);
    if (!reason) return res.status(400).json({ error: 'Indiquez le motif de la résiliation.' });
    if (cur.status !== 'actif') return res.status(409).json({ error: 'Seul un contrat actif peut être résilié.' });
    db.prepare("UPDATE contracts SET status = 'resilie', end_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, id);
    log(req.user, 'contract_terminate', 'contract', id, cur.number, 'Motif : ' + reason);
  } else if (to === 'annule') {
    const reason = s(req.body.reason, 300);
    if (!reason) return res.status(400).json({ error: 'Indiquez le motif de l’annulation.' });
    if (cur.status !== 'brouillon') return res.status(409).json({ error: 'Seul un brouillon peut être annulé : un contrat actif se termine ou se résilie.' });
    db.prepare("UPDATE contracts SET status = 'annule', end_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, id);
    log(req.user, 'contract_cancel', 'contract', id, cur.number, 'Motif : ' + reason);
  } else {
    return res.status(400).json({ error: 'Statut invalide.' });
  }
  res.json(detail(id));
});

// Suppression : administrateur seulement, brouillon seulement. Le numéro n'est jamais réutilisé.
router.delete('/:id', adminOnly, (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM contracts WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Contrat introuvable.' });
  if (cur.status !== 'brouillon') return res.status(409).json({ error: 'Seul un brouillon peut être supprimé : un contrat actif se termine ou se résilie.' });
  db.prepare('DELETE FROM contracts WHERE id = ?').run(id);
  log(req.user, 'contract_delete', 'contract', id, cur.number, 'Brouillon supprimé');
  res.json({ ok: true });
});


// Suppression groupée : administrateur seulement, brouillons et annulés uniquement
router.post('/bulk', adminOnly, (req, res) => {
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) return res.status(400).json({ error: 'Aucun contrat sélectionné.' });
  const deleted = [], skipped = [];
  db.transaction(() => {
    for (const id of ids) {
      const cur = db.prepare('SELECT * FROM contracts WHERE id = ?').get(id);
      if (!cur) { skipped.push({ id, reason: 'introuvable' }); continue; }
      if (!['brouillon', 'annule'].includes(cur.status)) {
        skipped.push({ id, number: cur.number, status: cur.status, reason: 'statut non supprimable' });
        continue;
      }
      db.prepare('DELETE FROM contracts WHERE id = ?').run(id);
      deleted.push({ id, number: cur.number, status: cur.status });
      log(req.user, 'contract_delete', 'contract', id, cur.number, 'Suppression groupée');
    }
  })();
  res.json({ ok: true, deleted: deleted.length, skipped: skipped.length, skipped_details: skipped });
});

module.exports = router;
