const db = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prospect_id INTEGER REFERENCES prospects(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read)');

function notify(userId, prospectId, message) {
  try {
    db.prepare('INSERT INTO notifications (user_id, prospect_id, message) VALUES (?, ?, ?)')
      .run(userId, prospectId, message);
  } catch (e) {
    console.error('notification non enregistrée :', e.message);
  }
}

function notifyAdmins(prospectId, message) {
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
  for (const a of admins) notify(a.id, prospectId, message);
}

module.exports = { notify, notifyAdmins };

// Migration : colonne « archived » (0 = actif, 1 = archivé)
const hasArchived = db.prepare('PRAGMA table_info(prospects)').all().some((c) => c.name === 'archived');
if (!hasArchived) db.exec('ALTER TABLE prospects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
