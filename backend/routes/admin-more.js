const router = require('express').Router();
const db = require('../db');
const { notify } = require('../notify');
const { auth, adminOnly } = require('../middleware/auth');
const { log } = require('../activity');

const staffOnly = (req, res, next) => (req.user && (req.user.role === 'admin' || req.user.role === 'assistante')) ? next() : res.status(403).json({ error: 'Accès refusé' });
router.use(auth, staffOnly);

const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);

const QUAL = ['VALIDE', 'REJETE', 'A_VERIFIER'];
const WEB = ['INCONNU', 'INEXISTANT', 'OBSOLETE', 'FONCTIONNEL', 'EN_CONSTRUCTION'];
const QL = { VALIDE: 'Validé', REJETE: 'Rejeté', A_VERIFIER: 'À vérifier' };
const WL = { INCONNU: 'Inconnu', INEXISTANT: 'Aucun site', OBSOLETE: 'Site obsolète', FONCTIONNEL: 'Site actif', EN_CONSTRUCTION: 'En construction' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REQ_PREFIX = 'Demande de suppression : ';

// ---------- Filtres communs (liste admin et export) ----------
function filters(query) {
  const where = [];
  const params = [];
  const q = query.q ? String(query.q) : '';
  if (q) {
    const like = '%' + q + '%';
    where.push('(p.company_name LIKE ? OR p.contact_name LIKE ? OR p.contact_email LIKE ? OR p.contact_phone LIKE ? OR p.city LIKE ? OR p.sector LIKE ? OR p.website_url LIKE ?)');
    for (let i = 0; i < 7; i++) params.push(like);
  }
  if (QUAL.includes(query.status)) { where.push('p.qualification_status = ?'); params.push(query.status); }
  if (WEB.includes(query.website)) { where.push('p.website_status = ?'); params.push(query.website); }
  if (query.owner) { where.push('p.owner_id = ?'); params.push(Number(query.owner)); }
  if (query.city) { where.push('p.city LIKE ?'); params.push('%' + query.city + '%'); }
  if (query.country) { where.push('p.country = ?'); params.push(String(query.country)); }
  if (query.sector) { where.push('p.sector LIKE ?'); params.push('%' + query.sector + '%'); }
  if (DATE_RE.test(query.from || '')) { where.push('date(p.created_at) >= ?'); params.push(query.from); }
  if (DATE_RE.test(query.to || '')) { where.push('date(p.created_at) <= ?'); params.push(query.to); }
  if (query.archived === '1') where.push('p.archived = 1');
  else if (query.archived !== 'all') where.push('p.archived = 0');
  if (query.ids) {
    const ids = String(query.ids).split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
    if (ids.length) {
      where.push('p.id IN (' + ids.map(() => '?').join(',') + ')');
      params.push(...ids);
    }
  }
  return { where, params };
}

// ---------- Export ----------
const COLS = [
  ['ID', (r) => r.id],
  ['Entreprise', (r) => r.company_name],
  ['Secteur', (r) => r.sector],
  ['Pays', (r) => r.country],
  ['Ville', (r) => r.city],
  ['Adresse', (r) => r.address],
  ['Contact', (r) => r.contact_name],
  ['Poste', (r) => r.contact_position],
  ['E-mail', (r) => r.contact_email],
  ['Téléphone', (r) => r.contact_phone],
  ['WhatsApp', (r) => r.contact_whatsapp],
  ['Site web', (r) => r.website_url],
  ['Situation du site', (r) => WL[r.website_status] || r.website_status],
  ['Statut', (r) => QL[r.qualification_status] || r.qualification_status],
  ['Responsable', (r) => r.owner_name],
  ['Créé le', (r) => r.created_at],
  ['Modifié le', (r) => r.updated_at],
  ['Archivé', (r) => (r.archived ? 'Oui' : 'Non')],
  ['Description', (r) => r.description],
];

// Protège contre l'injection de formules dans Excel
function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=@\t\r]/.test(s) || /^[+-]\D/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

// GET /api/admin/export?format=csv|json + mêmes filtres que la liste (+ ids=1,2,3)
router.get('/export', (req, res) => {
  const { where, params } = filters(req.query);
  const rows = all(
    'SELECT p.*, u.name AS owner_name FROM prospects p LEFT JOIN users u ON u.id = p.owner_id ' +
      (where.length ? 'WHERE ' + where.join(' AND ') : '') +
      ' ORDER BY p.created_at DESC, p.id DESC LIMIT 10000',
    ...params
  );
  const columns = COLS.map((c) => c[0]);
  const table = rows.map((r) => COLS.map((c) => c[1](r)));
  const format = req.query.format === 'json' ? 'json' : 'csv';
  log(req.user, 'export', 'prospect', null, rows.length + ' fiche(s)', format.toUpperCase());
  if (format === 'json') return res.json({ columns, rows: table, total: rows.length });
  const lines = [columns.map(cell).join(';')].concat(table.map((r) => r.map(cell).join(';')));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="prospects.csv"');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

// ---------- Actions groupées ----------
// POST /api/admin/bulk { ids, action: status|assign|archive|restore|delete, value?, reason? }
router.post('/bulk', (req, res) => {
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  const action = String(req.body.action || '');
  const value = req.body.value;
  const reason = String(req.body.reason || '').trim().slice(0, 500);
  if (!ids.length) return res.status(400).json({ error: 'Aucune fiche sélectionnée' });
  if (!['status', 'assign', 'archive', 'restore', 'delete'].includes(action)) {
    return res.status(400).json({ error: 'Action inconnue' });
  }
  if (action === 'status') {
    if (!QUAL.includes(value)) return res.status(400).json({ error: 'Statut invalide' });
    if (value === 'REJETE' && !reason) return res.status(400).json({ error: 'Le motif du rejet est obligatoire' });
  }
  let newOwner = null;
  if (action === 'assign') {
    newOwner = one('SELECT id, name FROM users WHERE id = ? AND active = 1', Number(value));
    if (!newOwner) return res.status(400).json({ error: 'Responsable inconnu ou désactivé' });
  }
  const rows = all('SELECT * FROM prospects WHERE id IN (' + ids.map(() => '?').join(',') + ')', ...ids);
  if (!rows.length) return res.status(404).json({ error: 'Fiches introuvables' });

  const hist = db.prepare('INSERT INTO status_history (prospect_id, user_id, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)');
  const notifs = [];
  const names = [];
  let done = 0;
  try {
    db.transaction(() => {
      for (const p of rows) {
        if (action === 'status') {
          if (p.qualification_status === value) continue;
          db.prepare("UPDATE prospects SET qualification_status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(value, req.user.id, p.id);
          hist.run(p.id, req.user.id, 'qualification_status', p.qualification_status, value);
          if (value === 'REJETE') {
            db.prepare('INSERT INTO comments (prospect_id, user_id, content) VALUES (?, ?, ?)').run(p.id, req.user.id, 'Motif de rejet : ' + reason);
          }
          if (value !== 'A_VERIFIER' && p.owner_id && p.owner_id !== req.user.id) {
            notifs.push([p.owner_id, p.id, 'Votre prospect « ' + p.company_name + ' » a été ' + (value === 'VALIDE' ? 'validé' : 'rejeté')]);
          }
        } else if (action === 'assign') {
          if (p.owner_id === newOwner.id) continue;
          db.prepare("UPDATE prospects SET owner_id = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(newOwner.id, req.user.id, p.id);
          if (newOwner.id !== req.user.id) notifs.push([newOwner.id, p.id, 'La fiche « ' + p.company_name + ' » vous a été attribuée']);
        } else if (action === 'archive' || action === 'restore') {
          const flag = action === 'archive' ? 1 : 0;
          if (p.archived === flag) continue;
          db.prepare("UPDATE prospects SET archived = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(flag, req.user.id, p.id);
        } else if (action === 'delete') {
          db.prepare('DELETE FROM notifications WHERE prospect_id = ?').run(p.id);
          db.prepare('DELETE FROM prospects WHERE id = ?').run(p.id);
        }
        names.push(p.company_name);
        done++;
      }
    })();
  } catch (e) {
    console.error('bulk :', e.message);
    return res.status(500).json({ error: 'Action groupée impossible : ' + e.message });
  }
  notifs.forEach((n) => notify(n[0], n[1], n[2]));
  let extra = '';
  if (action === 'status') extra = ' → ' + QL[value];
  if (action === 'assign') extra = ' → ' + newOwner.name;
  if (done) {
    log(req.user, 'bulk_' + action, 'prospect', done === 1 && action !== 'delete' ? rows[0].id : null, done + ' fiche(s)', names.join(', ') + extra);
  }
  res.json({ done, skipped: rows.length - done, missing: ids.length - rows.length });
});

// ---------- Doublons ----------
const phoneKey = (s) => {
  const d = String(s || '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-8) : '';
};
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

router.get('/duplicates', (req, res) => {
  const rows = all(`
    SELECT p.id, p.company_name, p.city, p.sector, p.contact_phone, p.contact_whatsapp, p.qualification_status, p.created_at,
           u.name AS owner_name, (SELECT COUNT(*) FROM comments c WHERE c.prospect_id = p.id) AS comments_count
    FROM prospects p LEFT JOIN users u ON u.id = p.owner_id
    WHERE p.archived = 0 ORDER BY p.created_at, p.id`);
  const parent = rows.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const links = [];
  const seen = new Map();
  const link = (key, i, why) => {
    if (!key) return;
    if (seen.has(key) && seen.get(key) !== i) {
      const a = find(seen.get(key));
      const b = find(i);
      if (a !== b) parent[b] = a;
      links.push([i, why]);
    } else if (!seen.has(key)) seen.set(key, i);
  };
  rows.forEach((r, i) => {
    const pk1 = phoneKey(r.contact_phone); if (pk1 && pk1.length >= 8) link('p:' + pk1, i, 'Même numéro de téléphone');
    const pk2 = phoneKey(r.contact_whatsapp); if (pk2 && pk2.length >= 8) link('p:' + pk2, i, 'Même numéro de téléphone');
    const n = norm(r.company_name);
    if (n.length >= 3) link('n:' + n + '|' + norm(r.city), i, 'Même nom et même ville');
  });
  const groups = new Map();
  rows.forEach((r, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, { items: [], reasons: new Set() });
    groups.get(root).items.push(r);
  });
  links.forEach(([i, why]) => groups.get(find(i)).reasons.add(why));
  const out = [...groups.values()]
    .filter((g) => g.items.length > 1)
    .map((g) => ({ items: g.items, reasons: [...g.reasons] }))
    .sort((a, b) => b.items.length - a.items.length);
  res.json({ groups: out });
});

// POST /api/admin/merge { keep, remove: [ids] } : les commentaires et l'historique sont déplacés
const MERGE_FIELDS = ['sector', 'contact_name', 'contact_position', 'contact_email', 'contact_phone', 'contact_whatsapp', 'city', 'address', 'website_url', 'description'];
router.post('/merge', (req, res) => {
  const keepId = Number(req.body.keep);
  const removeIds = [...new Set((Array.isArray(req.body.remove) ? req.body.remove : []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== keepId))];
  if (!keepId || !removeIds.length) return res.status(400).json({ error: 'Choisissez la fiche à conserver et au moins une fiche à fusionner' });
  const keep = one('SELECT * FROM prospects WHERE id = ?', keepId);
  if (!keep) return res.status(404).json({ error: 'Fiche à conserver introuvable' });
  const removed = removeIds
    .map((id) => one('SELECT p.*, u.name AS owner_name FROM prospects p LEFT JOIN users u ON u.id = p.owner_id WHERE p.id = ?', id))
    .filter(Boolean);
  if (!removed.length) return res.status(404).json({ error: 'Fiches à fusionner introuvables' });
  const patch = {};
  try {
    db.transaction(() => {
      for (const r of removed) {
        for (const f of MERGE_FIELDS) {
          const has = patch[f] || (keep[f] && String(keep[f]).trim());
          if (!has && r[f]) patch[f] = r[f];
        }
        db.prepare('UPDATE comments SET prospect_id = ? WHERE prospect_id = ?').run(keepId, r.id);
        db.prepare('UPDATE status_history SET prospect_id = ? WHERE prospect_id = ?').run(keepId, r.id);
        db.prepare('UPDATE notifications SET prospect_id = ? WHERE prospect_id = ?').run(keepId, r.id);
        db.prepare('INSERT INTO comments (prospect_id, user_id, content) VALUES (?, ?, ?)').run(
          keepId, req.user.id,
          'Fusion : la fiche « ' + r.company_name + ' » (créée le ' + String(r.created_at).slice(0, 10) + ', responsable : ' + (r.owner_name || '—') + ') a été fusionnée dans celle-ci.'
        );
        db.prepare('DELETE FROM prospects WHERE id = ?').run(r.id);
      }
      const keys = Object.keys(patch);
      db.prepare(
        'UPDATE prospects SET ' + keys.map((k) => k + ' = ?').join(', ') + (keys.length ? ', ' : '') +
        "updated_by = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(...keys.map((k) => patch[k]), req.user.id, keepId);
    })();
  } catch (e) {
    console.error('merge :', e.message);
    return res.status(500).json({ error: 'Fusion impossible : ' + e.message });
  }
  log(req.user, 'merge', 'prospect', keepId, keep.company_name, removed.map((r) => r.company_name).join(', '));
  res.json({ ok: true, merged: removed.length });
});

// ---------- Demandes de suppression ----------
router.get('/delete-requests', (req, res) => {
  const items = all(
    `SELECT c.id AS comment_id, c.content, c.created_at, u.name AS user_name,
            p.id AS prospect_id, p.company_name, p.city, p.archived, ow.name AS owner_name
     FROM comments c
     JOIN prospects p ON p.id = c.prospect_id
     JOIN users u ON u.id = c.user_id
     LEFT JOIN users ow ON ow.id = p.owner_id
     WHERE c.content LIKE ?
     ORDER BY c.created_at DESC, c.id DESC`,
    REQ_PREFIX + '%'
  );
  res.json({ items });
});

router.post('/delete-requests/:id/dismiss', (req, res) => {
  const c = one('SELECT c.id, c.prospect_id, c.content, p.company_name, p.owner_id FROM comments c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = ?', Number(req.params.id));
  if (!c || !String(c.content).startsWith(REQ_PREFIX)) return res.status(404).json({ error: 'Demande introuvable' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  if (c.owner_id && c.owner_id !== req.user.id) {
    notify(c.owner_id, c.prospect_id, 'Votre demande de suppression pour « ' + c.company_name + ' » a été refusée');
  }
  log(req.user, 'delete_request_refuse', 'prospect', c.prospect_id, c.company_name, null);
  res.json({ ok: true });
});

// ---------- Paramètres ----------
const getSetting = (k) => { const r = one('SELECT value FROM settings WHERE key = ?', k); return r ? r.value : null; };
const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));
function readList(k) {
  try { const a = JSON.parse(getSetting(k) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function cleanList(v) {
  if (!Array.isArray(v)) return null;
  const seen = new Set();
  const out = [];
  for (const x of v) {
    const s = String(x || '').trim().slice(0, 60);
    const k = s.toLowerCase();
    if (s && !seen.has(k)) { seen.add(k); out.push(s); }
  }
  return out.slice(0, 200);
}
function readCompany() {
  const o = {};
  for (const k of ['name', 'address', 'phone', 'email', 'ifu', 'rccm']) {
    o[k] = getSetting('company_' + k) || '';
  }
  return o;
}
const currentSettings = () => ({
  session_hours: Math.min(72, Math.max(1, Number(getSetting('session_hours')) || 8)),
  sectors: readList('sectors'),
  cities: readList('cities'),
  company: readCompany(),
});

router.get('/settings', adminOnly, (req, res) => res.json(currentSettings()));

router.put('/settings', adminOnly, (req, res) => {
  const changed = [];
  if (req.body.session_hours !== undefined) {
    const h = Math.round(Number(req.body.session_hours));
    if (!Number.isFinite(h)) return res.status(400).json({ error: 'Durée de session invalide' });
    setSetting('session_hours', Math.min(72, Math.max(1, h)));
    changed.push('durée de session');
  }
  for (const k of ['sectors', 'cities']) {
    if (req.body[k] !== undefined) {
      const list = cleanList(req.body[k]);
      if (!list) return res.status(400).json({ error: 'Liste invalide : ' + k });
      setSetting(k, JSON.stringify(list));
      changed.push(k === 'sectors' ? 'secteurs' : 'villes');
    }
  }
  if (req.body.company && typeof req.body.company === 'object') {
    const c = req.body.company;
    const compChanged = [];
    for (const k of ['name', 'address', 'phone', 'email', 'ifu', 'rccm']) {
      if (c[k] !== undefined) {
        setSetting('company_' + k, String(c[k]).trim().slice(0, 200));
        compChanged.push(k);
      }
    }
    if (compChanged.length) log(req.user, 'settings_company_update', 'settings', null, null, 'Champs : ' + compChanged.join(', '));
  }
  if (changed.length) log(req.user, 'settings_update', 'settings', null, null, changed.join(', '));
  res.json(currentSettings());
});

router.delete('/users/:id', adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT id, name, role, active FROM users WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable' });
  if (id === req.user.id) return res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte' });
  if (u.role === 'admin' && u.active) {
    const n = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(id).n;
    if (!n) return res.status(400).json({ error: 'Impossible de supprimer le dernier administrateur actif' });
  }
  const count = (sql) => db.prepare(sql).get(id, id).n;
  const used = [];
  const f = count('SELECT COUNT(*) AS n FROM prospects WHERE owner_id = ? OR updated_by = ?');
  const c = db.prepare('SELECT COUNT(*) AS n FROM comments WHERE user_id = ?').get(id).n;
  const h = db.prepare('SELECT COUNT(*) AS n FROM status_history WHERE user_id = ?').get(id).n;
  if (f) used.push(f + ' fiche(s)');
  if (c) used.push(c + ' commentaire(s)');
  if (h) used.push(h + ' changement(s) de statut');
  const ra = db.prepare('SELECT COUNT(*) AS n FROM appointments WHERE owner_id = ?').get(id).n;
  if (ra) used.push(ra + ' rendez-vous');
  if (used.length) {
    return res.status(409).json({ error: 'Suppression impossible : ce compte est lié à ' + used.join(', ') + '. Désactivez-le plutôt.' });
  }
  try {
    db.transaction(() => {
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
      try { db.prepare('UPDATE activity_log SET user_id = NULL WHERE user_id = ?').run(id); } catch (e) { /* colonne non modifiable */ }
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    })();
  } catch (e) {
    return res.status(409).json({ error: 'Suppression impossible : ce compte a un historique. Désactivez-le plutôt.' });
  }
  log(req.user, 'user_delete', 'user', id, u.name, null);
  res.json({ ok: true });
});
// DELETE /api/admin/activity : vide le journal, mais laisse une trace de l'opération
router.delete('/activity', adminOnly, (req, res) => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM activity_log').get().n;
  db.prepare('DELETE FROM activity_log').run();
  log(req.user, 'journal_clear', null, null, 'Journal d' + String.fromCharCode(39) + 'activité', n + ' entrée(s) supprimée(s)');
  res.json({ ok: true, deleted: n });
});

module.exports = router;
