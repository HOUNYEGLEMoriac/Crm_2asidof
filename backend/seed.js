// Données de démonstration. ATTENTION : vide prospects et commentaires.
require('dotenv').config();
const db = require('./db');

if (process.env.NODE_ENV === 'production') {
  console.error('Seed interdit en production');
  process.exit(1);
}
const users = db.prepare('SELECT id FROM users ORDER BY id').all().map((u) => u.id);
if (!users.length) {
  console.error("Créez d'abord des utilisateurs avec create-user.js");
  process.exit(1);
}

const data = [
  ['Boulangerie Dupont', 'Alimentation', 'Lyon', 'VALIDE', 'OBSOLETE'],
  ['Garage Martin', 'Automobile', 'Marseille', 'A_VERIFIER', 'INEXISTANT'],
  ['Cabinet Lefèvre', 'Juridique', 'Paris', 'VALIDE', 'FONCTIONNEL'],
  ['Pharmacie du Centre', 'Santé', 'Toulouse', 'REJETE', 'FONCTIONNEL'],
  ['Atelier Bois & Création', 'Artisanat', 'Nantes', 'A_VERIFIER', 'EN_CONSTRUCTION'],
  ['Restaurant Le Provençal', 'Restauration', 'Nice', 'VALIDE', 'OBSOLETE'],
  ['Auto-École Sécurité', 'Formation', 'Lille', 'A_VERIFIER', 'INCONNU'],
  ['Fleuriste Rose & Lys', 'Commerce', 'Bordeaux', 'VALIDE', 'INEXISTANT'],
  ['Plomberie Rapide', 'Bâtiment', 'Strasbourg', 'REJETE', 'INEXISTANT'],
  ['Cabinet Dentaire Blanc', 'Santé', 'Rennes', 'A_VERIFIER', 'OBSOLETE'],
  ['Librairie Page 42', 'Commerce', 'Grenoble', 'VALIDE', 'FONCTIONNEL'],
  ['Salon Coiffure Éclat', 'Beauté', 'Lyon', 'A_VERIFIER', 'INEXISTANT'],
  ['Agence Immo Horizon', 'Immobilier', 'Montpellier', 'VALIDE', 'OBSOLETE'],
  ['Menuiserie Bernard', 'Bâtiment', 'Dijon', 'REJETE', 'OBSOLETE'],
  ['Cave à Vins Terroir', 'Alimentation', 'Bordeaux', 'A_VERIFIER', 'EN_CONSTRUCTION'],
  ['Studio Yoga Zen', 'Bien-être', 'Paris', 'VALIDE', 'FONCTIONNEL'],
  ['Transport Express 31', 'Logistique', 'Toulouse', 'A_VERIFIER', 'INCONNU'],
  ['Épicerie Bio Naturelle', 'Alimentation', 'Annecy', 'VALIDE', 'INEXISTANT'],
  ['Cabinet Comptable Roux', 'Finance', 'Lyon', 'A_VERIFIER', 'OBSOLETE'],
  ['Photographe Lumière', 'Services', 'Marseille', 'REJETE', 'FONCTIONNEL'],
  ['Clinique Vétérinaire Patte', 'Santé', 'Nantes', 'VALIDE', 'OBSOLETE'],
  ['Pressing Clean 24', 'Services', 'Lille', 'A_VERIFIER', 'INEXISTANT'],
  ['Brasserie du Port', 'Restauration', 'Le Havre', 'VALIDE', 'EN_CONSTRUCTION'],
  ['Électricité Moderne', 'Bâtiment', 'Nancy', 'A_VERIFIER', 'INCONNU'],
];
const contacts = ['Paul Dupont', 'Sophie Martin', 'Karim Benali', 'Claire Lefèvre', 'Julien Moreau', 'Aïcha Diallo'];
const notes = [
  'Premier contact par téléphone, intéressé par une refonte.',
  'À rappeler la semaine prochaine.',
  "Le gérant demande un devis avant d'avancer.",
  'Site web très ancien, bonne opportunité.',
];
const slug = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');

const insP = db.prepare(`INSERT INTO prospects
  (company_name, sector, contact_name, contact_email, contact_phone, city, website_url,
   qualification_status, website_status, owner_id, created_at, updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?, datetime('now', ?), datetime('now', ?))`);
const insC = db.prepare('INSERT INTO comments (prospect_id, user_id, content) VALUES (?,?,?)');

db.transaction(() => {
  db.exec("DELETE FROM comments; DELETE FROM prospects; DELETE FROM sqlite_sequence WHERE name IN ('prospects','comments');");
  data.forEach(([name, sector, city, qual, web], i) => {
    const s = slug(name);
    const hasSite = web !== 'INEXISTANT' && web !== 'INCONNU';
    const ago = `-${(i * 7) % 30} days`;
    const id = insP.run(
      name, sector, contacts[i % contacts.length], `contact@${s}.fr`,
      `06 ${String(10 + i).padStart(2, '0')} 20 30 40`, city,
      hasSite ? `https://www.${s}.fr` : null,
      qual, web, users[i % users.length], ago, ago
    ).lastInsertRowid;
    if (i % 3 === 0) insC.run(id, users[i % users.length], notes[i % notes.length]);
  });
})();

console.log(`${data.length} prospects de démonstration créés`);
