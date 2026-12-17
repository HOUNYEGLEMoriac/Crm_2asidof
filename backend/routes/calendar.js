'use strict';
const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { log } = require('../activity');
const { notify } = require('../notify');

const router = express.Router();
router.use(auth);

const TYPES = ['client', 'prospection', 'appel', 'interne'];
const STATUTS = ['planifie', 'termine', 'annule'];
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isStaff = (u) => u.role === 'admin' || u.role === 'assistante';
const s = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const fr = (d) => String(d).split('-').reverse().join('/');

// Colonne "nom" de la table prospects : détectée une fois au chargement
const pcols = db.prepare('PRAGMA table_info(prospects)').all().map((c) => c.name);
const PNAME = ['company', 'company_name', 'business_name', 'name', 'nom', 'entreprise', 'contact_name']
  .find((c) => pcols.includes(c));
const PEXPR = PNAME
  ? "COALESCE(NULLIF(p." + PNAME + ", ''), 'Fiche ' || p.id)"
  : "('Fiche ' || p.id)";

const SELECT = 'SELECT a.*, u.name AS owner_name, ' + PEXPR + ' AS prospect_name ' +
  'FROM appointments a JOIN users u ON u.id = a.owner_id ' +
  'LEFT JOIN prospects p ON p.id = a.prospect_id';

const getOne = (id) => db.prepare(SELECT + ' WHERE a.id = ?').get(id);

function validate(d) {
  if (!d.title) return 'Le titre est obligatoire.';
  if (!TYPES.includes(d.type)) return 'Type de rendez-vous invalide.';
  if (!STATUTS.includes(d.status)) return 'Statut invalide.';
  if (!RE_DATE.test(d.date) || isNaN(new Date(d.date + 'T00:00:00'))) return 'Date invalide.';
  if (!RE_TIME.test(d.start_time) || !RE_TIME.test(d.end_time)) return 'Heures invalides (format HH:MM).';
  if (d.end_time <= d.start_time) return "L'heure de fin doit être après l'heure de début.";
  return null;
}

function pastError(d) {
  const n = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const today = n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate());
  const now = p2(n.getHours()) + ':' + p2(n.getMinutes());
  if (d.date < today) return 'La date choisie est déjà passée.';
  if (d.date === today && d.start_time < now) return "L'heure de début est déjà passée.";
  return null;
}
function checkOwner(id) {
  if (!Number.isInteger(id)) return false;
  const u = db.prepare('SELECT id, active FROM users WHERE id = ?').get(id);
  return !!u && u.active !== 0;
}

function checkProspect(pid, ownerId) {
  const p = db.prepare('SELECT id, owner_id FROM prospects WHERE id = ?').get(pid);
  if (!p || p.owner_id !== ownerId) return 'Fiche prospect introuvable pour ce responsable.';
  return null;
}

function findConflicts(ownerId, date, start, end, excludeId) {
  return db.prepare(
    "SELECT id, title, start_time, end_time FROM appointments " +
    "WHERE owner_id = ? AND date = ? AND status <> 'annule' AND id <> ? " +
    "AND start_time < ? AND end_time > ? ORDER BY start_time"
  ).all(ownerId, date, excludeId || 0, end, start);
}

function tell(actor, ownerId, text) {
  if (!ownerId || ownerId === actor.id) return;
  try { notify(ownerId, null, text + ' (par ' + actor.name + ')'); } catch (e) { /* non bloquant */ }
}

// Liste (BM : uniquement ses rendez-vous ; staff : tous, filtre owner possible)
router.get('/', (req, res) => {
  const where = [];
  const args = [];
  const { from, to, owner } = req.query;
  if (from && RE_DATE.test(from)) { where.push('a.date >= ?'); args.push(from); }
  if (to && RE_DATE.test(to)) { where.push('a.date <= ?'); args.push(to); }
  if (!isStaff(req.user)) {
    where.push('a.owner_id = ?'); args.push(req.user.id);
  } else if (owner && /^[0-9]+$/.test(String(owner))) {
    where.push('a.owner_id = ?'); args.push(Number(owner));
  }
  const sql = SELECT + (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY a.date, a.start_time';
  res.json(db.prepare(sql).all(...args));
});

// Collaborateurs (staff)
router.get('/people', (req, res) => {
  if (!isStaff(req.user)) return res.status(403).json({ error: 'Accès refusé.' });
  res.json(db.prepare(
    "SELECT id, name, role FROM users WHERE COALESCE(active, 1) = 1 ORDER BY role, name"
  ).all());
});

// Fiches prospects liables
router.get('/prospects', (req, res) => {
  if (req.user.role === 'assistante') return res.status(403).json({ error: 'Accès refusé.' });
  let ownerId = req.user.id;
  if (req.user.role === 'admin' && /^[0-9]+$/.test(String(req.query.owner || ''))) {
    ownerId = Number(req.query.owner);
  }
  const rows = db.prepare(
    'SELECT p.id AS id, ' + PEXPR + ' AS name FROM prospects p ' +
    'WHERE p.owner_id = ? AND COALESCE(p.archived, 0) = 0 ORDER BY name'
  ).all(ownerId);
  res.json(rows);
});

router.post('/', (req, res) => {
  const b = req.body || {};
  const ownerId = isStaff(req.user) && b.owner_id ? Number(b.owner_id) : req.user.id;
  if (!checkOwner(ownerId)) return res.status(400).json({ error: 'Responsable introuvable ou inactif.' });
  const d = {
    title: s(b.title, 150), type: b.type || 'client', date: s(b.date, 10),
    start_time: s(b.start_time, 5), end_time: s(b.end_time, 5),
    location: s(b.location, 200), notes: s(b.notes, 2000), status: 'planifie',
  };
  const err = validate(d) || pastError(d);
  if (err) return res.status(400).json({ error: err });
  let pid = null;
  if (req.user.role !== 'assistante' && b.prospect_id) {
    pid = Number(b.prospect_id);
    const e = checkProspect(pid, ownerId);
    if (e) return res.status(400).json({ error: e });
  }
  const info = db.prepare(
    'INSERT INTO appointments (title, type, date, start_time, end_time, location, notes, ' +
    'owner_id, prospect_id, status, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  ).run(d.title, d.type, d.date, d.start_time, d.end_time, d.location, d.notes,
    ownerId, pid, d.status, req.user.id);
  const row = getOne(info.lastInsertRowid);
  log(req.user, 'appointment_create', 'appointment', row.id, d.title,
    fr(d.date) + ' ' + d.start_time + '-' + d.end_time + ' · ' + row.owner_name);
  tell(req.user, ownerId, 'Nouveau rendez-vous : ' + d.title + ' le ' + fr(d.date) + ' à ' + d.start_time);
  res.status(201).json({
    appointment: row,
    conflicts: findConflicts(ownerId, d.date, d.start_time, d.end_time, row.id),
  });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!cur || (!isStaff(req.user) && cur.owner_id !== req.user.id)) {
    return res.status(404).json({ error: 'Rendez-vous introuvable.' });
  }
  const b = req.body || {};
  const pick = (k, max) => (b[k] === undefined ? cur[k] : s(b[k], max));
  const d = {
    title: pick('title', 150), type: b.type === undefined ? cur.type : b.type,
    date: pick('date', 10), start_time: pick('start_time', 5), end_time: pick('end_time', 5),
    location: pick('location', 200), notes: pick('notes', 2000),
    status: b.status === undefined ? cur.status : b.status,
  };
  let ownerId = cur.owner_id;
  if (isStaff(req.user) && b.owner_id !== undefined && b.owner_id !== null && b.owner_id !== '') {
    ownerId = Number(b.owner_id);
    if (!checkOwner(ownerId)) return res.status(400).json({ error: 'Responsable introuvable ou inactif.' });
  }
  const moved = d.date !== cur.date || d.start_time !== cur.start_time;
  const err = validate(d) || (moved ? pastError(d) : null);
  if (err) return res.status(400).json({ error: err });
  let pid = cur.prospect_id;
  if (req.user.role !== 'assistante' && b.prospect_id !== undefined) {
    pid = b.prospect_id ? Number(b.prospect_id) : null;
  }
  if (pid != null && (b.prospect_id !== undefined || ownerId !== cur.owner_id)) {
    const e = checkProspect(pid, ownerId);
    if (e) {
      if (ownerId !== cur.owner_id && b.prospect_id === undefined) pid = null;
      else return res.status(400).json({ error: e });
    }
  }
  db.prepare(
    "UPDATE appointments SET title=?, type=?, date=?, start_time=?, end_time=?, location=?, notes=?, " +
    "owner_id=?, prospect_id=?, status=?, updated_at=datetime('now') WHERE id=?"
  ).run(d.title, d.type, d.date, d.start_time, d.end_time, d.location, d.notes,
    ownerId, pid, d.status, id);
  const row = getOne(id);

  let action = 'appointment_update';
  let verb = 'Rendez-vous modifié';
  if (d.status !== cur.status) {
    if (d.status === 'annule') { action = 'appointment_cancel'; verb = 'Rendez-vous annulé'; }
    else if (d.status === 'termine') { action = 'appointment_done'; verb = 'Rendez-vous terminé'; }
    else { action = 'appointment_restore'; verb = 'Rendez-vous rétabli'; }
  }
  log(req.user, action, 'appointment', id, d.title,
    fr(d.date) + ' ' + d.start_time + '-' + d.end_time + ' · ' + row.owner_name);
  tell(req.user, ownerId, verb + ' : ' + d.title + ' le ' + fr(d.date) + ' à ' + d.start_time);
  if (ownerId !== cur.owner_id) {
    tell(req.user, cur.owner_id, 'Rendez-vous réattribué à un autre collaborateur : ' + d.title);
  }
  res.json({
    appointment: row,
    conflicts: d.status === 'annule' ? [] : findConflicts(ownerId, d.date, d.start_time, d.end_time, id),
  });
});

router.delete('/:id', (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Seul un administrateur peut supprimer un rendez-vous.' });
  }
  const id = Number(req.params.id);
  const cur = getOne(id);
  if (!cur) return res.status(404).json({ error: 'Rendez-vous introuvable.' });
  db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  log(req.user, 'appointment_delete', 'appointment', id, cur.title,
    fr(cur.date) + ' ' + cur.start_time + '-' + cur.end_time + ' · ' + cur.owner_name);
  tell(req.user, cur.owner_id, 'Rendez-vous supprimé : ' + cur.title + ' du ' + fr(cur.date));
  res.json({ ok: true });
});

module.exports = router;
