const db = require('./db');

// Écrit une ligne dans le journal. user = { id, name } ou null.
function log(user, action, entity, entityId, label, detail) {
  try {
    db.prepare(
      'INSERT INTO activity_log (user_id, user_name, action, entity, entity_id, label, detail) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      user ? user.id : null,
      user ? user.name : null,
      action,
      entity || null,
      entityId == null ? null : entityId,
      label || null,
      detail ? String(detail).slice(0, 300) : null
    );
  } catch (e) {
    console.error('journal :', e.message);
  }
}

const getProspect = (id) =>
  id ? db.prepare('SELECT id, company_name, qualification_status, archived FROM prospects WHERE id = ?').get(id) : null;

// Intercepteur placé devant /api/prospects : journalise les actions réussies
// sans modifier le code de la route elle-même.
function trackProspects(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const seg = req.originalUrl.split('?')[0].split('/').filter(Boolean); // api, prospects, id, comments, cid
  const id = Number(seg[2]) || null;
  const sub = seg[3] || '';
  const before = getProspect(id);
  let body = null;
  const originalJson = res.json.bind(res);
  res.json = (b) => { body = b; return originalJson(b); };

  res.on('finish', () => {
    try {
      if (res.statusCode >= 400 || !req.user) return;
      const who = { id: req.user.id, name: req.user.name };
      const input = req.body || {};

      if (!id && req.method === 'POST') {
        const created = (body && (body.prospect || body)) || {};
        log(who, 'prospect_create', 'prospect', created.id, created.company_name || input.company_name, null);
        return;
      }
      if (!id) return;

      if (!sub && req.method === 'DELETE') {
        log(who, 'prospect_delete', 'prospect', id, before && before.company_name, null);
        return;
      }
      if (!sub && (req.method === 'PUT' || req.method === 'PATCH')) {
        const after = getProspect(id);
        if (!before || !after) return;
        let done = false;
        if (before.qualification_status !== after.qualification_status) {
          log(who, 'prospect_status', 'prospect', id, after.company_name,
            before.qualification_status + ' → ' + after.qualification_status);
          done = true;
        }
        if (before.archived !== after.archived) {
          log(who, after.archived ? 'prospect_archive' : 'prospect_restore', 'prospect', id, after.company_name, null);
          done = true;
        }
        if (!done) log(who, 'prospect_update', 'prospect', id, after.company_name, null);
        return;
      }
      if (sub === 'comments' && req.method === 'POST') {
        log(who, 'comment_add', 'prospect', id, before && before.company_name, input.content);
        return;
      }
      if (sub === 'comments' && req.method === 'DELETE') {
        log(who, 'comment_delete', 'prospect', id, before && before.company_name, null);
      }
    } catch (e) {
      console.error('journal :', e.message);
    }
  });
  next();
}

module.exports = { log, trackProspects };
