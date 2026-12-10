const jwt = require('jsonwebtoken');
const db = require('../db');

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Non authentifié' });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token invalide ou expiré' });
  }
  // Le compte et son rôle sont relus en base : un compte désactivé est refusé
  // immédiatement et un changement de rôle s'applique sans reconnexion.
  const row = db.prepare('SELECT id, name, role, active FROM users WHERE id = ?').get(payload.id);
  if (!row) return res.status(401).json({ error: 'Utilisateur introuvable' });
  if (!row.active) return res.status(401).json({ error: 'Compte désactivé' });
  req.user = { id: row.id, name: row.name, role: row.role };
  next();
}

function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Accès réservé aux administrateurs' });
  }
  next();
}

module.exports = { auth, adminOnly };
