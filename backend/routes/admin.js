const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
require('../notify'); // garantit l'existence de la colonne prospects.archived
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');

const staffOnly = (req, res, next) => (req.user && (req.user.role === 'admin' || req.user.role === 'assistante')) ? next() : res.status(403).json({ error: 'Accès refusé' });
router.use(auth, staffOnly);

const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const userRow = (id) =>
  one('SELECT id, name, email, role, active, last_login, created_at FROM users WHERE id = ?', id);

function tempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  for (const b of crypto.randomBytes(12)) s += alphabet[b % alphabet.length];
  return s;
}

// ---------- Utilisateurs ----------

// GET /api/admin/users?q= : tous les comptes avec activité
router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let rows = all(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.last_login, u.created_at,
      (SELECT COUNT(*) FROM prospects p WHERE p.owner_id = u.id AND p.archived = 0) AS prospects_count
    FROM users u
    ORDER BY u.active DESC, u.name COLLATE NOCASE`);
  if (q) rows = rows.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  res.json(rows);
});

// PUT /api/admin/users/:id : modifier nom, email, rôle
router.put('/users/:id', adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const u = userRow(id);
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable' });
  const name = req.body.name !== undefined ? String(req.body.name).trim() : u.name;
  const email = req.body.email !== undefined ? String(req.body.email).trim().toLowerCase() : u.email;
  const role = req.body.role !== undefined ? req.body.role : u.role;
  if (!name || name.length > 100) return res.status(400).json({ error: 'Nom invalide' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Email invalide' });
  if (!['admin', 'bm', 'assistante'].includes(role)) return res.status(400).json({ error: 'Rôle invalide' });
  if (email !== u.email && one('SELECT 1 FROM users WHERE email = ? AND id <> ?', email, id)) {
    return res.status(409).json({ error: 'Cet email existe déjà' });
  }
  if (role !== u.role && id === req.user.id) {
    return res.status(400).json({ error: 'Vous ne pouvez pas modifier votre propre rôle' });
  }
  const changes = [];
  if (name !== u.name) changes.push('nom : ' + u.name + ' → ' + name);
  if (email !== u.email) changes.push('email : ' + u.email + ' → ' + email);
  if (role !== u.role) changes.push('rôle : ' + u.role + ' → ' + role);
  db.prepare('UPDATE users SET name = ?, email = ?, role = ? WHERE id = ?').run(name, email, role, id);
  if (changes.length) log(req.user, 'user_update', 'user', id, name, changes.join(' ; '));
  res.json(userRow(id));
});

// POST /api/admin/users/:id/active { active: true|false } : désactiver / réactiver
router.post('/users/:id/active', adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const u = userRow(id);
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable' });
  const active = req.body.active === true || req.body.active === 1 ? 1 : 0;
  if (id === req.user.id && !active) {
    return res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte' });
  }
  db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active, id);
  log(req.user, active ? 'user_activate' : 'user_deactivate', 'user', id, u.name, null);
  res.json(userRow(id));
});

// POST /api/admin/users/:id/reset-password { password? } : mot de passe temporaire
router.post('/users/:id/reset-password', adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const u = userRow(id);
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable' });
  let password = req.body && req.body.password ? String(req.body.password) : '';
  if (password && (password.length < 8 || password.length > 72)) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir entre 8 et 72 caractères' });
  }
  if (!password) password = tempPassword();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), id);
  log(req.user, 'user_password_reset', 'user', id, u.name, null);
  res.json({ ok: true, password });
});

// ---------- Journal d'activité ----------

// GET /api/admin/activity?user=&action=&from=&to=&q=&page=&limit=
router.get('/activity', adminOnly, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const where = [];
  const args = [];
  if (req.query.user) { where.push('a.user_id = ?'); args.push(Number(req.query.user)); }
  if (req.query.action) { where.push('a.action = ?'); args.push(String(req.query.action)); }
  if (req.query.from) { where.push('date(a.created_at) >= date(?)'); args.push(String(req.query.from)); }
  if (req.query.to) { where.push('date(a.created_at) <= date(?)'); args.push(String(req.query.to)); }
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(a.label LIKE ? OR a.detail LIKE ? OR COALESCE(u.name, a.user_name) LIKE ?)');
    const like = '%' + q + '%';
    args.push(like, like, like);
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const base = 'FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ' + w;
  const total = one('SELECT COUNT(*) AS n ' + base, ...args).n;
  const items = all(
    'SELECT a.id, a.user_id, COALESCE(u.name, a.user_name) AS user_name, a.action, a.entity, a.entity_id, a.label, a.detail, a.created_at ' +
      base + ' ORDER BY a.id DESC LIMIT ? OFFSET ?',
    ...args, limit, (page - 1) * limit
  );
  const actions = all('SELECT DISTINCT action FROM activity_log ORDER BY action').map((r) => r.action);
  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), actions });
});

// ---------- Pilotage ----------

// GET /api/admin/pending : nombre de fiches à valider (pastille du menu)
router.get('/pending', (req, res) => {
  const n = one("SELECT COUNT(*) AS n FROM prospects WHERE archived = 0 AND qualification_status = 'A_VERIFIER'").n;
  res.json({ count: n });
});

// GET /api/admin/overview?range=7|30|12m : tableau de bord global
router.get('/overview', adminOnly, (req, res) => {
  const range = ['7', '30', '12m'].includes(String(req.query.range)) ? String(req.query.range) : '30';
  const modifier = range === '7' ? '-7 days' : range === '30' ? '-30 days' : '-365 days';

  const total = one('SELECT COUNT(*) AS n FROM prospects WHERE archived = 0').n;
  const pending = one("SELECT COUNT(*) AS n FROM prospects WHERE archived = 0 AND qualification_status = 'A_VERIFIER'").n;
  const addedThisMonth = one("SELECT COUNT(*) AS n FROM prospects WHERE archived = 0 AND created_at >= date('now', 'start of month')").n;
  const activeBms = one("SELECT COUNT(*) AS n FROM users WHERE role = 'bm' AND active = 1").n;
  const rangeTotal = one("SELECT COUNT(*) AS n FROM prospects WHERE archived = 0 AND created_at >= datetime('now', ?)", modifier).n;

  const qualification = { VALIDE: 0, REJETE: 0, A_VERIFIER: 0 };
  all("SELECT qualification_status AS k, COUNT(*) AS n FROM prospects WHERE archived = 0 AND created_at >= datetime('now', ?) GROUP BY k", modifier)
    .forEach((r) => { qualification[r.k] = r.n; });
  const website = { INCONNU: 0, INEXISTANT: 0, OBSOLETE: 0, FONCTIONNEL: 0, EN_CONSTRUCTION: 0 };
  all("SELECT website_status AS k, COUNT(*) AS n FROM prospects WHERE archived = 0 AND created_at >= datetime('now', ?) GROUP BY k", modifier)
    .forEach((r) => { website[r.k] = r.n; });

  const perBm = all(`
    SELECT u.id, u.name, u.role, u.active,
      COUNT(p.id) AS saisis,
      COALESCE(SUM(p.qualification_status = 'VALIDE'), 0) AS valides,
      COALESCE(SUM(p.qualification_status = 'REJETE'), 0) AS rejetes,
      COALESCE(SUM(p.qualification_status = 'A_VERIFIER'), 0) AS a_verifier
    FROM users u
    LEFT JOIN prospects p ON p.owner_id = u.id AND p.archived = 0 AND p.created_at >= datetime('now', ?)
    GROUP BY u.id`, modifier)
    .filter((u) => u.role === 'bm' || u.saisis > 0)
    .map((u) => ({ ...u, taux: u.saisis ? Math.round((u.valides * 100) / u.saisis) : 0 }))
    .sort((a, b) => b.valides - a.valides || b.saisis - a.saisis);

  const withPct = (rows) => rows.map((r) => ({ ...r, pct: rangeTotal ? Math.round((r.n * 100) / rangeTotal) : 0 }));
  const topSectors = withPct(all(
    `SELECT COALESCE(NULLIF(TRIM(sector), ''), 'Non renseigné') AS name, COUNT(*) AS n
     FROM prospects WHERE archived = 0 AND created_at >= datetime('now', ?)
     GROUP BY name ORDER BY n DESC LIMIT 5`, modifier));
  const topCities = withPct(all(
    `SELECT COALESCE(NULLIF(TRIM(city), ''), 'Non renseignée') AS name, COUNT(*) AS n
     FROM prospects WHERE archived = 0 AND created_at >= datetime('now', ?)
     GROUP BY name ORDER BY n DESC LIMIT 5`, modifier));

  // Évolution sur 12 mois (mois vides inclus)
  const months = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  }
  const counts = {};
  all("SELECT strftime('%Y-%m', created_at) AS m, COUNT(*) AS n FROM prospects WHERE archived = 0 AND created_at >= ? GROUP BY m", months[0] + '-01')
    .forEach((r) => { counts[r.m] = r.n; });
  const perMonth = months.map((m) => ({ m, n: counts[m] || 0 }));

  res.json({
    range,
    total,
    pending,
    addedThisMonth,
    activeBms,
    rangeTotal,
    rangeValides: qualification.VALIDE,
    rangePending: qualification.A_VERIFIER,
    rangeActiveBms: perBm.filter((u) => u.role === 'bm' && u.active && u.saisis > 0).length,
    validationRate: rangeTotal ? Math.round((qualification.VALIDE * 100) / rangeTotal) : 0,
    qualification,
    website,
    noSite: website.INEXISTANT,
    perBm,
    perMonth,
    topSectors,
    topCities,
  });
});

module.exports = router;
