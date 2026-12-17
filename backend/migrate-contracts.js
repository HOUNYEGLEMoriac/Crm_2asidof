'use strict';
// Contrats. Montant en FCFA entier (TTC). Un seul contrat par devis (index unique partiel).
// Statut « annule » ajouté : si l'ancien CHECK est encore là, la table est reconstruite (lignes copiées).
const COLS = 'id, number, client_id, quote_id, subject, start_date, end_date, amount, status, clauses, end_reason, created_by, created_at, updated_at';
const DDL = `
  CREATE TABLE contracts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    number      TEXT NOT NULL UNIQUE,
    client_id   INTEGER NOT NULL REFERENCES clients(id),
    quote_id    INTEGER REFERENCES quotes(id),
    subject     TEXT NOT NULL DEFAULT '',
    start_date  TEXT NOT NULL,
    end_date    TEXT NOT NULL,
    amount      INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','actif','termine','resilie','annule')),
    clauses     TEXT NOT NULL DEFAULT '',
    end_reason  TEXT NOT NULL DEFAULT '',
    created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`;
module.exports = function migrateContracts(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'contracts'").get();
  if (!row) {
    db.exec(DDL);
  } else if (!row.sql.includes("'annule'")) {
    db.transaction(() => {
      db.exec('DROP INDEX IF EXISTS idx_contracts_client; DROP INDEX IF EXISTS idx_contracts_status; DROP INDEX IF EXISTS uq_contracts_quote;');
      db.exec('ALTER TABLE contracts RENAME TO contracts_old');
      db.exec(DDL);
      db.exec('INSERT INTO contracts (' + COLS + ') SELECT ' + COLS + ' FROM contracts_old');
      db.exec('DROP TABLE contracts_old');
    })();
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_contracts_client ON contracts(client_id);
    CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts(status);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_contracts_quote ON contracts(quote_id) WHERE quote_id IS NOT NULL;
  `);
};
