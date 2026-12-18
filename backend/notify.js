const db = require('./db');
const { today, addDays, fr, nowHM } = require('./dates');

db.exec(`CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prospect_id INTEGER REFERENCES prospects(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read)');

const ncols = db.prepare('PRAGMA table_info(notifications)').all().map((c) => c.name);
if (!ncols.includes('link')) db.exec('ALTER TABLE notifications ADD COLUMN link TEXT');
if (!ncols.includes('dedupe_key')) db.exec('ALTER TABLE notifications ADD COLUMN dedupe_key TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL');

const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const toMin = (t) => { const a = String(t || '0:0').split(':').map(Number); return (a[0] || 0) * 60 + (a[1] || 0); };

function notify(userId, prospectId, message, link, dedupeKey) {
  try {
    if (dedupeKey) {
      const row = db.prepare('SELECT id, is_read FROM notifications WHERE user_id = ? AND dedupe_key = ?').get(userId, dedupeKey);
      if (row) {
        if (row.is_read === 0) {
          db.prepare('UPDATE notifications SET message = ?, link = ? WHERE id = ?').run(message, link || null, row.id);
        }
        return;
      }
      db.prepare('INSERT INTO notifications (user_id, prospect_id, message, link, dedupe_key) VALUES (?, ?, ?, ?, ?)')
        .run(userId, prospectId || null, message, link || null, dedupeKey);
      return;
    }
    db.prepare('INSERT INTO notifications (user_id, prospect_id, message, link) VALUES (?, ?, ?, ?)')
      .run(userId, prospectId || null, message, link || null);
  } catch (e) {
    console.error('notification non enregistrée :', e.message);
  }
}

function notifyAdmins(prospectId, message, link, dedupeKey) {
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND COALESCE(active,1) = 1").all();
  for (const a of admins) notify(a.id, prospectId, message, link, dedupeKey);
}

function notifyStaff(message, link, dedupeKey, excludeIds) {
  const ex = Array.isArray(excludeIds) ? excludeIds : (excludeIds != null ? [excludeIds] : []);
  const staff = db.prepare("SELECT id FROM users WHERE role IN ('admin','assistante') AND COALESCE(active,1) = 1").all();
  for (const s of staff) {
    if (ex.includes(s.id)) continue;
    notify(s.id, null, message, link, dedupeKey);
  }
}

function materializeFor(user) {
  if (!user || !user.id) return;
  const t = today();
  const tomorrow = addDays(t, 1);
  const now = nowHM();
  const nowMin = toMin(now);
  try {
    const rows = db.prepare(
      "SELECT a.id, a.title, a.date, a.start_time FROM appointments a " +
      "WHERE a.status = 'planifie' AND a.date IN (?, ?) " +
      "AND (a.owner_id = ? OR a.id IN (SELECT appointment_id FROM appointment_guests WHERE user_id = ?))"
    ).all(t, tomorrow, user.id, user.id);
    for (const a of rows) {
      const startMin = toMin(a.start_time);
      const keyBase = a.id + '-' + a.date + '-' + a.start_time;
      if (a.date === t) {
        if (startMin >= nowMin) {
          notify(user.id, null, 'Rappel : rendez-vous aujourd’hui à ' + a.start_time + ' — ' + a.title, '#/calendar', 'rdv-day-' + keyBase);
          if (startMin <= nowMin + 60) {
            notify(user.id, null, 'Rappel : rendez-vous dans moins d’une heure à ' + a.start_time + ' — ' + a.title, '#/calendar', 'rdv-h1-' + keyBase);
          }
        }
      } else if (a.date === tomorrow) {
        notify(user.id, null, 'Rappel : rendez-vous demain à ' + a.start_time + ' — ' + a.title, '#/calendar', 'rdv-d1-' + keyBase);
      }
    }
  } catch (e) { /* non bloquant */ }

  if (user.role !== 'admin' && user.role !== 'assistante') return;

  try {
    const qs = db.prepare("SELECT id, number, valid_until FROM quotes WHERE status = 'envoye' AND valid_until < ?").all(t);
    for (const q of qs) {
      notifyStaff('Devis ' + q.number + ' expiré le ' + fr(q.valid_until), '#/quotes/' + q.id, 'quote-exp-' + q.id + '-' + q.valid_until, null);
    }
  } catch (e) { /* non bloquant */ }

  try {
    const cs = db.prepare("SELECT id, number, end_date FROM contracts WHERE status = 'actif' AND end_date >= ? AND end_date <= ?").all(t, addDays(t, 30));
    for (const c of cs) {
      notifyStaff('Contrat ' + c.number + ' arrive à échéance le ' + fr(c.end_date), '#/contracts/' + c.id, 'contract-exp-' + c.id + '-' + c.end_date, null);
    }
  } catch (e) { /* non bloquant */ }

  try {
    const invs = db.prepare(
      "SELECT i.id, i.number, i.due_date, i.total_ttc - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id), 0) AS balance " +
      "FROM invoices i WHERE i.status = 'emise' AND i.due_date <= ?"
    ).all(addDays(t, 7));
    for (const i of invs) {
      if (!(i.balance > 0)) continue;
      if (i.due_date < t) {
        notifyStaff('Facture ' + i.number + ' en retard (échéance ' + fr(i.due_date) + ') — reste ' + money(i.balance), '#/invoices/' + i.id, 'invoice-late-' + i.id + '-' + i.due_date, null);
      } else {
        notifyStaff('Facture ' + i.number + ' à échéance le ' + fr(i.due_date) + ' — reste ' + money(i.balance), '#/invoices/' + i.id, 'invoice-soon-' + i.id + '-' + i.due_date, null);
      }
    }
  } catch (e) { /* non bloquant */ }

  if (user.role === 'admin') {
    try {
      const n = db.prepare("SELECT COUNT(*) AS n FROM prospects WHERE qualification_status = 'A_VERIFIER' AND COALESCE(archived, 0) = 0").get().n;
      if (n > 0) {
        notifyAdmins(null, n + ' prospect' + (n > 1 ? 's' : '') + ' en attente de validation', '#/validation', 'prospects-pending');
      }
    } catch (e) { /* non bloquant */ }
  }
}

module.exports = { notify, notifyAdmins, notifyStaff, materializeFor };

const hasArchived = db.prepare('PRAGMA table_info(prospects)').all().some((c) => c.name === 'archived');
if (!hasArchived) db.exec('ALTER TABLE prospects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
