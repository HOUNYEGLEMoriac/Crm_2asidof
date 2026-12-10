// Usage : node create-user.js "Nom" email@exemple.com MotDePasse [admin|bm]
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

const [name, email, password, role = 'bm'] = process.argv.slice(2);
if (!name || !email || !password || password.length < 8 || !['admin', 'bm'].includes(role)) {
  console.error('Usage : node create-user.js "Nom" email MotDePasse(8+) [admin|bm]');
  process.exit(1);
}
try {
  db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), role);
  console.log(`Utilisateur créé : ${name} (${role})`);
} catch (e) {
  console.error('Erreur :', e.message);
  process.exit(1);
}
