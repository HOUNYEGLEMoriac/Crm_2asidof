'use strict';
// Numéro suivant (DEV, CTR, FAC) pour une année. À appeler DANS une transaction.
module.exports = function nextNumber(db, type, year) {
  db.prepare('INSERT OR IGNORE INTO counters (type, year, last_number) VALUES (?, ?, 0)').run(type, year);
  db.prepare('UPDATE counters SET last_number = last_number + 1 WHERE type = ? AND year = ?').run(type, year);
  const n = db.prepare('SELECT last_number FROM counters WHERE type = ? AND year = ?').get(type, year).last_number;
  return type + '-' + year + '-' + String(n).padStart(3, '0');
};
