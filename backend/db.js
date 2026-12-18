const Database = require('better-sqlite3');
const path = require('path');

// Hébergeur à disque en lecture seule (Vercel) : la base va dans /tmp
const DB_FILE = process.env.VERCEL ? '/tmp/crm.db' : path.join(__dirname, 'crm.db');
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'bm' CHECK (role IN ('admin','bm')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prospects (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name         TEXT NOT NULL,
  sector               TEXT,
  contact_name         TEXT,
  contact_email        TEXT,
  contact_phone        TEXT,
  city                 TEXT,
  website_url          TEXT,
  qualification_status TEXT NOT NULL DEFAULT 'A_VERIFIER'
    CHECK (qualification_status IN ('VALIDE','REJETE','A_VERIFIER')),
  website_status       TEXT NOT NULL DEFAULT 'INCONNU'
    CHECK (website_status IN ('INCONNU','INEXISTANT','OBSOLETE','FONCTIONNEL','EN_CONSTRUCTION')),
  owner_id             INTEGER REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  content     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS status_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id),
  field       TEXT NOT NULL CHECK (field IN ('qualification_status','website_status')),
  old_value   TEXT,
  new_value   TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_prospects_status  ON prospects(qualification_status);
CREATE INDEX IF NOT EXISTS idx_prospects_company ON prospects(company_name);
CREATE INDEX IF NOT EXISTS idx_prospects_owner   ON prospects(owner_id);
CREATE INDEX IF NOT EXISTS idx_comments_prospect ON comments(prospect_id);
CREATE INDEX IF NOT EXISTS idx_history_prospect  ON status_history(prospect_id);
`);

// Migration : colonne updated_by sur une base créée avant cette version
const cols = db.prepare('PRAGMA table_info(prospects)').all().map((c) => c.name);
if (!cols.includes('updated_by')) {
  db.exec('ALTER TABLE prospects ADD COLUMN updated_by INTEGER REFERENCES users(id)');
}

// Migration : champs du nouveau formulaire (adresse, description, poste, WhatsApp)
{
  const cols = db.prepare('PRAGMA table_info(prospects)').all().map((c) => c.name);
  for (const name of ['address', 'description', 'contact_position', 'contact_whatsapp', 'country']) {
    if (!cols.includes(name)) db.exec('ALTER TABLE prospects ADD COLUMN ' + name + ' TEXT');
  }
}

// Migration : administration (comptes désactivables, dernière connexion, journal d'activité, paramètres)
{
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!ucols.includes('active')) db.exec('ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!ucols.includes('last_login')) db.exec('ALTER TABLE users ADD COLUMN last_login TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER,
      user_name  TEXT,
      action     TEXT NOT NULL,
      entity     TEXT,
      entity_id  INTEGER,
      label      TEXT,
      detail     TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_activity_date ON activity_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
}
// Rôle « assistante » + table des rendez-vous (voir migrate-assistante.js)
require('./migrate-assistante')(db);
// Personnes concernées par un rendez-vous (voir migrate-guests.js)
require('./migrate-guests')(db);

// Clients (voir migrate-clients.js)
require('./migrate-clients')(db);
// Devis et numérotation (voir migrate-quotes.js)
require('./migrate-quotes')(db);
// Contrats (voir migrate-contracts.js)
require('./migrate-contracts')(db);
// Factures, lignes et paiements (voir migrate-invoices.js)
require('./migrate-invoices')(db);
module.exports = db;
