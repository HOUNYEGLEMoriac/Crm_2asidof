'use strict';
// Compteurs de numérotation, devis et lignes de devis. Montants en FCFA entiers.
module.exports = function migrateQuotes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS counters (
      type        TEXT NOT NULL,
      year        INTEGER NOT NULL,
      last_number INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (type, year)
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      number        TEXT NOT NULL UNIQUE,
      client_id     INTEGER NOT NULL REFERENCES clients(id),
      subject       TEXT NOT NULL DEFAULT '',
      status        TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','envoye','accepte','refuse','annule')),
      issue_date    TEXT NOT NULL,
      valid_until   TEXT NOT NULL,
      notes         TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      total_ht      INTEGER NOT NULL DEFAULT 0,
      total_tva     INTEGER NOT NULL DEFAULT 0,
      total_ttc     INTEGER NOT NULL DEFAULT 0,
      created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS quote_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      quote_id    INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
      position    INTEGER NOT NULL DEFAULT 1,
      description TEXT NOT NULL,
      quantity    REAL NOT NULL,
      unit_price  INTEGER NOT NULL,
      discount    REAL NOT NULL DEFAULT 0,
      vat_rate    REAL NOT NULL DEFAULT 18,
      line_ht     INTEGER NOT NULL DEFAULT 0,
      line_tva    INTEGER NOT NULL DEFAULT 0,
      line_ttc    INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_quotes_client ON quotes(client_id);
    CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
    CREATE INDEX IF NOT EXISTS idx_qitems_quote ON quote_items(quote_id);
  `);
};
