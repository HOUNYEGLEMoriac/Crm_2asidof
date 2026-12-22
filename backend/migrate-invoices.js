'use strict';
// Factures, lignes de facture et paiements. Montants en FCFA entiers.
// Le numéro (FAC-AAAA-001) est NULL tant que la facture est un brouillon : il est attribué à l'émission.
// snap_client / snap_company : copie (JSON) du client et de l'en-tête société, figée à l'émission.
module.exports = function migrateInvoices(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      number        TEXT UNIQUE,
      client_id     INTEGER NOT NULL REFERENCES clients(id),
      quote_id      INTEGER REFERENCES quotes(id),
      subject       TEXT NOT NULL DEFAULT '',
      status        TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','emise','annulee')),
      issue_date    TEXT,
      due_date      TEXT NOT NULL,
      notes         TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      total_ht      INTEGER NOT NULL DEFAULT 0,
      total_tva     INTEGER NOT NULL DEFAULT 0,
      total_ttc     INTEGER NOT NULL DEFAULT 0,
      snap_client   TEXT NOT NULL DEFAULT '',
      snap_company  TEXT NOT NULL DEFAULT '',
      created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS invoice_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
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
    CREATE TABLE IF NOT EXISTS payments (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id  INTEGER NOT NULL REFERENCES invoices(id),
      paid_at     TEXT NOT NULL,
      amount      INTEGER NOT NULL CHECK (amount > 0),
      method      TEXT NOT NULL CHECK (method IN ('especes','virement','mobile_money','cheque')),
      reference   TEXT NOT NULL DEFAULT '',
      created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_invoices_client ON invoices(client_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
    CREATE INDEX IF NOT EXISTS idx_invoices_quote ON invoices(quote_id);
    CREATE INDEX IF NOT EXISTS idx_iitems_invoice ON invoice_items(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
  `);
  // Bases créées avant l'ajout de la photographie : colonnes ajoutées si absentes
  const cols = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name);
  if (!cols.includes('snap_client')) db.exec("ALTER TABLE invoices ADD COLUMN snap_client TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('snap_company')) db.exec("ALTER TABLE invoices ADD COLUMN snap_company TEXT NOT NULL DEFAULT ''");
  const cols2 = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name);
  if (!cols2.includes('verify_code')) db.exec("ALTER TABLE invoices ADD COLUMN verify_code TEXT");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_verify ON invoices(verify_code) WHERE verify_code IS NOT NULL');
  const missing = db.prepare("SELECT id FROM invoices WHERE number IS NOT NULL AND (verify_code IS NULL OR verify_code = '')").all();
  if (missing.length) {
    const crypto = require('crypto');
    const upd = db.prepare('UPDATE invoices SET verify_code = ? WHERE id = ?');
    for (const r of missing) upd.run(crypto.randomBytes(16).toString('hex'), r.id);
  }
};
