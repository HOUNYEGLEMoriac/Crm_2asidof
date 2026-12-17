'use strict';
const express = require('express');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');
const router = express.Router();
router.use(auth);
// Admin et assistante uniquement : les BM n'ont aucun accès aux clients.
router.use((req, res, next) => {
  if (req.user.role === 'admin' || req.user.role === 'assistante') return next();
  res.status(403).json({ error: 'Accès réservé à l’administration.' });
});

const TYPES = ['particulier', 'entreprise'];
const FIELDS = ['type', 'name', 'contact_name', 'email', 'phone', 'whatsapp', 'address', 'city', 'country', 'ifu', 'notes'];
const MAX = { name: 150, contact_name: 120, email: 150, phone: 40, whatsapp: 40, address: 250, city: 100, country: 100, ifu: 40, notes: 2000 };
const LABELS = { type: 'Type', name: 'Nom', contact_name: 'Contact', email: 'E-mail', phone: 'Téléphone', whatsapp: 'WhatsApp', address: 'Adresse', city: 'Ville', country: 'Pays', ifu: 'IFU', notes: 'Notes' };
const s = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const rid = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

// Nettoie et valide. cur = fiche actuelle (modification) : les champs absents sont conservés.
function clean(b, cur) {
  b = b || {};
  const d = {};
  for (const f of FIELDS) {
    if (b[f] === undefined && cur) d[f] = cur[f];
    else d[f] = f === 'type' ? String(b[f] || 'entreprise') : s(b[f], MAX[f]);
  }
  if (!TYPES.includes(d.type)) return { error: 'Type de client invalide.' };
  if (!d.name) return { error: 'Le nom ou la raison sociale est obligatoire.' };
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return { error: 'Adresse e-mail invalide.' };
  return { d };
}

// Doublons : nom et e-mail sans majuscules ni espaces en trop, téléphone sans espaces ni indicatif (8 derniers chiffres).
const nName = (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
const nMail = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
const nPhone = (v) => { const x = String(v || '').replace(/\D/g, ''); return x.length >= 8 ? x.slice(-8) : ''; };
function findDuplicates(d, excludeId) {
  const rows = db.prepare('SELECT id, name, email, phone, whatsapp, status FROM clients WHERE id != ?').all(excludeId || 0);
  const n = nName(d.name), e = nMail(d.email);
  const ph = [nPhone(d.phone), nPhone(d.whatsapp)].filter(Boolean);
  const out = [];
  for (const r of rows) {
    const why = [];
    if (n && nName(r.name) === n) why.push('même nom');
    if (e && nMail(r.email) === e) why.push('même e-mail');
    if (ph.length) {
      const rp = [nPhone(r.phone), nPhone(r.whatsapp)];
      if (ph.some((x) => rp.includes(x))) why.push('même téléphone');
    }
    if (why.length) out.push({ id: r.id, name: r.name, status: r.status, reasons: why });
  }
  return out;
}

// Liste : ?status=actif (défaut) | archive | all, ?q=texte
router.get('/', (req, res) => {
  const st = ['actif', 'archive', 'all'].includes(req.query.status) ? req.query.status : 'actif';
  const q = s(req.query.q, 80).toLowerCase();
  let rows = db.prepare('SELECT * FROM clients ORDER BY name COLLATE NOCASE').all();
  if (st !== 'all') rows = rows.filter((r) => r.status === st);
  if (q) rows = rows.filter((r) => [r.name, r.contact_name, r.email, r.phone, r.city].join(' ').toLowerCase().includes(q));
  res.json(rows);
});

// Alerte de doublon (non bloquante) : ?name=&email=&phone=&whatsapp=&exclude=
router.get('/duplicates', (req, res) => {
  const d = { name: s(req.query.name, 150), email: s(req.query.email, 150), phone: s(req.query.phone, 40), whatsapp: s(req.query.whatsapp, 40) };
  res.json(findDuplicates(d, rid(req.query.exclude)));
});

// Le prospect a-t-il déjà été converti ?
router.get('/by-prospect/:pid', (req, res) => {
  const c = db.prepare('SELECT id, name FROM clients WHERE prospect_id = ?').get(rid(req.params.pid));
  res.json({ client_id: c ? c.id : null, name: c ? c.name : null });
});

router.get('/:id', (req, res) => {
  const c = db.prepare('SELECT c.*, u.name AS created_by_name FROM clients c LEFT JOIN users u ON u.id = c.created_by WHERE c.id = ?').get(rid(req.params.id));
  if (!c) return res.status(404).json({ error: 'Client introuvable.' });
  if (c.prospect_id && req.user.role === 'admin') {
    const p = db.prepare('SELECT company_name FROM prospects WHERE id = ?').get(c.prospect_id);
    c.prospect_name = p ? p.company_name : null;
  }
  if (req.user.role !== 'admin') c.prospect_id = c.prospect_id ? c.prospect_id : null;
  res.json(c);
});

router.post('/', (req, res) => {
  const v = clean(req.body, null);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  const dup = findDuplicates(d, 0);
  const r = db.prepare(
    'INSERT INTO clients (type, name, contact_name, email, phone, whatsapp, address, city, country, ifu, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(d.type, d.name, d.contact_name, d.email, d.phone, d.whatsapp, d.address, d.city, d.country, d.ifu, d.notes, req.user.id);
  const id = Number(r.lastInsertRowid);
  log(req.user, 'client_create', 'client', id, d.name, 'Création directe');
  res.status(201).json({ client: db.prepare('SELECT * FROM clients WHERE id = ?').get(id), duplicates: dup });
});

router.put('/:id', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Client introuvable.' });
  const v = clean(req.body, cur);
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.d;
  const changes = FIELDS.filter((f) => String(cur[f]) !== String(d[f]))
    .map((f) => LABELS[f] + ' : ' + (cur[f] || '(vide)') + ' → ' + (d[f] || '(vide)'));
  if (changes.length) {
    db.prepare(
      "UPDATE clients SET type=?, name=?, contact_name=?, email=?, phone=?, whatsapp=?, address=?, city=?, country=?, ifu=?, notes=?, updated_at=datetime('now') WHERE id=?"
    ).run(d.type, d.name, d.contact_name, d.email, d.phone, d.whatsapp, d.address, d.city, d.country, d.ifu, d.notes, id);
    log(req.user, 'client_update', 'client', id, d.name, changes.join(' ; '));
  }
  res.json({ client: db.prepare('SELECT * FROM clients WHERE id = ?').get(id), duplicates: findDuplicates(d, id) });
});

// Archivage / réactivation : { status: 'archive' | 'actif' }
router.post('/:id/status', (req, res) => {
  const id = rid(req.params.id);
  const cur = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Client introuvable.' });
  const st = req.body && req.body.status;
  if (st !== 'actif' && st !== 'archive') return res.status(400).json({ error: 'Statut invalide.' });
  if (cur.status !== st) {
    db.prepare("UPDATE clients SET status = ?, updated_at = datetime('now') WHERE id = ?").run(st, id);
    log(req.user, st === 'archive' ? 'client_archive' : 'client_unarchive', 'client', id, cur.name, cur.status + ' → ' + st);
  }
  res.json(db.prepare('SELECT * FROM clients WHERE id = ?').get(id));
});

// Conversion prospect VALIDE → client (admin) : copie unique, dans une transaction.
router.post('/from-prospect/:pid', adminOnly, (req, res) => {
  const pid = rid(req.params.pid);
  const p = pid ? db.prepare('SELECT * FROM prospects WHERE id = ?').get(pid) : null;
  if (!p) return res.status(404).json({ error: 'Prospect introuvable.' });
  if (p.qualification_status !== 'VALIDE') return res.status(400).json({ error: 'Seul un prospect validé peut être converti en client.' });
  const tx = db.transaction(() => {
    const ex = db.prepare('SELECT id FROM clients WHERE prospect_id = ?').get(pid);
    if (ex) return { exists: ex.id };
    const r = db.prepare(
      'INSERT INTO clients (type, name, contact_name, email, phone, whatsapp, address, city, country, prospect_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
    ).run('entreprise', s(p.company_name, 150), s(p.contact_name, 120), s(p.contact_email, 150), s(p.contact_phone, 40),
      s(p.contact_whatsapp, 40), s(p.address, 250), s(p.city, 100), s(p.country, 100), pid, req.user.id);
    return { id: Number(r.lastInsertRowid) };
  });
  let out;
  try { out = tx(); } catch (e) {
    if (/UNIQUE/i.test(e.message)) return res.status(409).json({ error: 'Ce prospect a déjà été converti en client.' });
    throw e;
  }
  if (out.exists) return res.status(409).json({ error: 'Ce prospect a déjà été converti en client.', client_id: out.exists });
  log(req.user, 'client_convert', 'client', out.id, p.company_name, 'Conversion du prospect n° ' + pid);
  res.status(201).json({ client: db.prepare('SELECT * FROM clients WHERE id = ?').get(out.id) });
});

module.exports = router;
