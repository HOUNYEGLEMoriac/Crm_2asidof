// Comptes et fiches de démonstration : créés seulement si la base est vide
// et si DEMO_ADMIN_PASSWORD et DEMO_BM_PASSWORD sont définis.
const bcrypt = require('bcryptjs');
const db = require('./db');

const adminPwd = process.env.DEMO_ADMIN_PASSWORD;
const bmPwd = process.env.DEMO_BM_PASSWORD;
const assistPwd = process.env.DEMO_ASSISTANTE_PASSWORD;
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
  if (assistPwd) {
    addUser.run('Assistante démo', 'assistante@demo.test', bcrypt.hashSync(assistPwd, 10), 'assistante');
  }
  const dayOf = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const addAppt = db.prepare(
    'INSERT INTO appointments (title, type, date, start_time, end_time, location, owner_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  addAppt.run('Présentation de l’offre - Garage Central', 'client', dayOf(1), '10:00', '11:00', 'Paris', bmId, bmId);
  addAppt.run('Appel de suivi - Transports Rapides', 'appel', dayOf(2), '14:30', '15:00', 'Téléphone', bmId, bmId);
  addAppt.run('Point d’équipe', 'interne', dayOf(3), '09:00', '09:45', 'Bureau', bmId, bmId);
  console.log('Comptes et fiches de démonstration créés');
}
