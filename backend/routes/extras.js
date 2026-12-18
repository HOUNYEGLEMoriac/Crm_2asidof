const router = require('express').Router();
const db = require('../db');
const { auth } = require('../middleware/auth');
let bcrypt;
try { bcrypt = require('bcrypt'); } catch (e) { bcrypt = require('bcryptjs'); }
const { materializeFor } = require('../notify');

// ---- Profil ----
router.get('/account', auth, (req, res) => {
  const u = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(req.user.id);
  if (!u) return res.status(404).json({ error: 'Compte introuvable' });
  res.json(u);
});

router.put('/account', auth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  const email = String(req.body.email || '').trim().slice(0, 150);
  if (name.length < 2) return res.status(400).json({ error: 'Le nom doit contenir au moins 2 caractères' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide' });
  const taken = db.prepare('SELECT 1 FROM users WHERE lower(email) = lower(?) AND id <> ?').get(email, req.user.id);
  if (taken) return res.status(400).json({ error: 'Cette adresse e-mail est déjà utilisée' });
  db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(name, email, req.user.id);
  res.json(db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(req.user.id));
});

// Erreur 400 (et non 401) si le mot de passe actuel est faux : un 401 déconnecterait l'utilisateur
router.put('/account/password', auth, (req, res) => {
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');
  if (next.length < 8) return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 8 caractères' });
  if (next.length > 72) return res.status(400).json({ error: 'Le nouveau mot de passe est trop long (72 caractères maximum)' });
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Compte introuvable' });
  const col = ['password_hash', 'password', 'passwordHash', 'pass_hash', 'hash'].find((c) => c in row);
  if (!col) return res.status(500).json({ error: 'Colonne du mot de passe introuvable' });
  if (!bcrypt.compareSync(current, row[col])) return res.status(400).json({ error: 'Mot de passe actuel incorrect' });
  if (current === next) return res.status(400).json({ error: 'Le nouveau mot de passe doit être différent de l’actuel' });
  db.prepare('UPDATE users SET ' + col + ' = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), req.user.id);
  res.json({ ok: true });
});

// ---- Notifications ----
router.get('/notifications', auth, (req, res) => {
  try { materializeFor(req.user); } catch (e) { /* non bloquant */ }
  const items = db
    .prepare(`SELECT id, prospect_id, message, link, is_read, created_at FROM notifications
              WHERE user_id = ? ORDER BY id DESC LIMIT 30`)
    .all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).n;
  res.json({ unread, items });
});

router.post('/notifications/read-all', auth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

router.post('/notifications/:id/read', auth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

module.exports = router;
