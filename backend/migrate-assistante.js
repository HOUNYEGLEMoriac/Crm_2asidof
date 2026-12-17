'use strict';
// Migration : rôle « assistante » + table des rendez-vous.
// SQLite ne sait pas modifier un CHECK : la table users est reconstruite
// (méthode officielle), puis appointments est créée. Sans effet au 2e passage.

function rebuildUsers(db, createSql) {
  const idx = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'users' AND sql IS NOT NULL"
  ).all();
  let seq = null;
  try {
    const r = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'users'").get();
    if (r) seq = r.seq;
  } catch (e) { /* pas de séquence */ }
  db.pragma('foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    db.exec('DROP TABLE IF EXISTS users_new');
    db.exec(createSql);
    db.exec('INSERT INTO users_new SELECT * FROM users');
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
    idx.forEach((i) => db.exec(i.sql));
    if (seq !== null) {
      const r = db.prepare("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'users'").run(seq);
      if (!r.changes) db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('users', ?)").run(seq);
    }
    db.exec('COMMIT');
    console.log('Migration users : rôle assistante autorisé');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* rien */ }
    console.error('Migration users : ÉCHEC, base inchangée :', e.message);
  } finally {
    db.pragma('foreign_keys = ON');
  }
  const bad = db.prepare('PRAGMA foreign_key_check').all();
  if (bad.length) console.error('foreign_key_check : ' + bad.length + ' anomalie(s)');
}

module.exports = function migrateAssistante(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (row && row.sql && !row.sql.includes('assistante')) {
    const reCheck = /role\s+IN\s*\(\s*'admin'\s*,\s*'bm'\s*\)/i;
    const reName = /^\s*CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?("users"|`users`|\[users\]|users)/i;
    if (!reCheck.test(row.sql) || !reName.test(row.sql)) {
      console.error('Migration users : structure inattendue, rôle assistante NON activé');
    } else {
      const createSql = row.sql
        .replace(reName, 'CREATE TABLE users_new')
        .replace(reCheck, "role IN ('admin','bm','assistante')");
      rebuildUsers(db, createSql);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT NOT NULL,
      type        TEXT NOT NULL DEFAULT 'client' CHECK (type IN ('client','prospection','appel','interne')),
      date        TEXT NOT NULL,
      start_time  TEXT NOT NULL,
      end_time    TEXT NOT NULL,
      location    TEXT NOT NULL DEFAULT '',
      notes       TEXT NOT NULL DEFAULT '',
      owner_id    INTEGER NOT NULL REFERENCES users(id),
      prospect_id INTEGER REFERENCES prospects(id) ON DELETE SET NULL,
      status      TEXT NOT NULL DEFAULT 'planifie' CHECK (status IN ('planifie','termine','annule')),
      created_by  INTEGER,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments(date);
    CREATE INDEX IF NOT EXISTS idx_appt_owner ON appointments(owner_id);
  `);
};
