'use strict';
// Clients. Un client créé depuis un prospect est une copie unique (prospect_id conservé).
// Index unique : un prospect ne peut être converti qu'une fois ; plusieurs NULL sont acceptés.
module.exports = function migrateClients(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      type         TEXT NOT NULL DEFAULT 'entreprise' CHECK (type IN ('particulier','entreprise')),
      name         TEXT NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '',
      email        TEXT NOT NULL DEFAULT '',
      phone        TEXT NOT NULL DEFAULT '',
      whatsapp     TEXT NOT NULL DEFAULT '',
      address      TEXT NOT NULL DEFAULT '',
      city         TEXT NOT NULL DEFAULT '',
      country      TEXT NOT NULL DEFAULT '',
      ifu          TEXT NOT NULL DEFAULT '',
      notes        TEXT NOT NULL DEFAULT '',
      prospect_id  INTEGER REFERENCES prospects(id) ON DELETE SET NULL,
      status       TEXT NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','archive')),
      created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_clients_prospect ON clients(prospect_id);
    CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(status);
  `);
};
