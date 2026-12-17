'use strict';
// Personnes concernées par un rendez-vous (en plus du responsable).
// Table de liaison : un rendez-vous n'est jamais copié, il est seulement relié à ses invités.
module.exports = function migrateGuests(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointment_guests (
      appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (appointment_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_guest_user ON appointment_guests(user_id);
  `);
};
