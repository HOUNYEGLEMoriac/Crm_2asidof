const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { error: 'Trop de tentatives, réessayez dans 15 minutes' },
});

// POST /api/auth/login
router.post('/login', loginLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
  }
  if (user.active === 0) {
    return res.status(403).json({ error: 'Ce compte est désactivé. Contactez un administrateur.' });
  }
  db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(user.id);
  log({ id: user.id, name: user.name }, 'login', 'session', null, null, null);
  const payload = { id: user.id, name: user.name, role: user.role };
  const setting = db.prepare("SELECT value FROM settings WHERE key = 'session_hours'").get();
  const hours = Math.min(72, Math.max(1, Number(setting && setting.value) || 8));
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: hours + 'h' });
  res.json({ token, user: { ...payload, email: user.email } });
});

// GET /api/auth/me
router.get('/me', auth, (req, res) => {
  const user = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Utilisateur introuvable' });
  res.json(user);
});

// GET /api/auth/users : liste (pour les filtres et l'affectation)
router.get('/users', auth, (req, res) => {
  // scope-bm : un BM ne voit pas les autres utilisateurs (il ne reçoit que son propre compte)
  if (req.user.role !== 'admin') {
    return res.json(db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').all(req.user.id));
  }
  res.json(db.prepare('SELECT id, name, email, role, created_at, active, last_login FROM users ORDER BY name').all());
});

// POST /api/auth/users : création d'un compte (admin)
router.post('/users', auth, adminOnly, (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const role = ['admin', 'assistante'].includes(req.body.role) ? req.body.role : 'bm';
  if (!name || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    return res.status(400).json({ error: 'Nom, email valide et mot de passe (8 caractères min) requis' });
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'Cet email existe déjà' });
  }
  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email, hash, role);
  log(req.user, 'user_create', 'user', Number(info.lastInsertRowid), name, role);
  res.status(201).json({ id: info.lastInsertRowid, name, email, role });
});

module.exports = router;
