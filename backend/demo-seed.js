// Comptes et fiches de démonstration : créés seulement si la base est vide
// et si DEMO_ADMIN_PASSWORD et DEMO_BM_PASSWORD sont définis.
const bcrypt = require('bcryptjs');
const db = require('./db');

const adminPwd = process.env.DEMO_ADMIN_PASSWORD;
const bmPwd = process.env.DEMO_BM_PASSWORD;
const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

if (count === 0 && adminPwd && bmPwd) {
  const addUser = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
  addUser.run('Administrateur démo', 'admin@demo.test', bcrypt.hashSync(adminPwd, 10), 'admin');
  const bmId = addUser.run('Business Manager démo', 'bm@demo.test', bcrypt.hashSync(bmPwd, 10), 'bm').lastInsertRowid;
  const add = db.prepare(
    'INSERT INTO prospects (company_name, sector, contact_name, city, qualification_status, website_status, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const rows = [
    ['Boulangerie Soleil', 'Alimentation', 'Awa Koné', 'Lyon', 'A_VERIFIER', 'INEXISTANT'],
    ['Garage Central', 'Automobile', 'Paul Martin', 'Paris', 'VALIDE', 'FONCTIONNEL'],
    ['Studio Beauté Lumière', 'Beauté', 'Sarah Diallo', 'Lille', 'A_VERIFIER', 'OBSOLETE'],
    ['Cabinet Juridique Nord', 'Juridique', 'Marc Leroy', 'Nantes', 'REJETE', 'INCONNU'],
    ['Transports Rapides', 'Logistique', 'Ibrahim Sow', 'Marseille', 'VALIDE', 'EN_CONSTRUCTION'],
    ['Restaurant Le Baobab', 'Restauration', 'Fatou Ba', 'Toulouse', 'A_VERIFIER', 'INEXISTANT'],
  ];
  for (const r of rows) add.run(...r, bmId);
  console.log('Comptes et fiches de démonstration créés');
}
