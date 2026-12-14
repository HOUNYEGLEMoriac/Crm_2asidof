const router = require('express').Router();
const db = require('../db');
const { auth } = require('../middleware/auth');
const { notify, notifyAdmins } = require('../notify');

router.use(auth);

const QUAL = ['VALIDE', 'REJETE', 'A_VERIFIER'];
const WEB = ['INCONNU', 'INEXISTANT', 'OBSOLETE', 'FONCTIONNEL', 'EN_CONSTRUCTION'];
const TEXT_FIELDS = [
  'company_name', 'sector', 'contact_name', 'contact_position', 'contact_email',
  'contact_phone', 'contact_whatsapp', 'city', 'address', 'website_url',
];
const LONG_FIELDS = { description: 2000 };
const TRACKED = ['qualification_status', 'website_status'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isAdmin = (req) => req.user.role === 'admin';

// Charge un prospect. Un Business Manager n'accède qu'aux siens :
// pour les autres, la réponse est « introuvable » (on ne révèle pas leur existence).
function loadAllowed(req, res) {
  const p = db.prepare('SELECT * FROM prospects WHERE id = ?').get(Number(req.params.id));
  if (!p || (!isAdmin(req) && p.owner_id !== req.user.id)) {
    res.status(404).json({ error: 'Prospect introuvable' });
    return null;
  }
  return p;
}

// Clé de comparaison d'un numéro : ses 8 derniers chiffres
function phoneKey(s) {
  const d = String(s || '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-8) : '';
}

// Valide et nettoie le body. Retourne { data, errors }
function validate(body, { partial }) {
  const data = {};
  const errors = [];
  for (const f of TEXT_FIELDS) {
    if (body[f] !== undefined) data[f] = String(body[f]).trim().slice(0, 255) || null;
  }
  for (const [f, max] of Object.entries(LONG_FIELDS)) {
    if (body[f] !== undefined) data[f] = String(body[f]).trim().slice(0, max) || null;
  }
  if (!partial && !data.company_name) errors.push("Le nom de l'entreprise est obligatoire");
  if (partial && 'company_name' in data && !data.company_name) errors.push("Le nom de l'entreprise est obligatoire");
  if (data.contact_email && !/^\S+@\S+\.\S+$/.test(data.contact_email)) errors.push('Email de contact invalide');
  if (body.qualification_status !== undefined) {
    if (!QUAL.includes(body.qualification_status)) errors.push('Statut de qualification invalide');
    else data.qualification_status = body.qualification_status;
  }
  if (body.website_status !== undefined) {
    if (!WEB.includes(body.website_status)) errors.push('Situation du site invalide');
    else data.website_status = body.website_status;
  }
  if (body.owner_id !== undefined) {
    if (body.owner_id === null || body.owner_id === '') data.owner_id = null;
    else if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(Number(body.owner_id))) errors.push('Business Manager inconnu');
    else data.owner_id = Number(body.owner_id);
  }
  if (body.archived !== undefined) data.archived = [true, 1, '1', 'true'].includes(body.archived) ? 1 : 0;
  return { data, errors };
}

// GET /api/prospects?q=&status=&website=&owner=&city=&sector=&from=&to=&sort=&order=&page=&limit=
router.get('/', (req, res) => {
  const { q, status, website, city, sector, from, to } = req.query;
  // Un BM ne voit que ses fiches : le paramètre owner est ignoré pour lui
  const owner = isAdmin(req) ? req.query.owner : String(req.user.id);
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const sortCols = {
    company_name: 'p.company_name',
    city: 'p.city',
    qualification_status: 'p.qualification_status',
    website_status: 'p.website_status',
    created_at: 'p.created_at',
    updated_at: 'p.updated_at',
  };
  const sortCol = sortCols[req.query.sort] || 'p.created_at';
  const order = req.query.order === 'asc' ? 'ASC' : 'DESC';

  const where = [];
  const params = [];
  if (q) {
    const like = `%${q}%`;
    where.push(`(p.company_name LIKE ? OR p.contact_name LIKE ? OR p.contact_email LIKE ?
                 OR p.contact_phone LIKE ? OR p.city LIKE ? OR p.sector LIKE ? OR p.website_url LIKE ?)`);
    params.push(like, like, like, like, like, like, like);
  }
  if (QUAL.includes(status)) { where.push('p.qualification_status = ?'); params.push(status); }
  if (WEB.includes(website)) { where.push('p.website_status = ?'); params.push(website); }
  if (owner) { where.push('p.owner_id = ?'); params.push(Number(owner)); }
  if (req.query.archived === '1') where.push('p.archived = 1'); else where.push('p.archived = 0');
  if (city) { where.push('p.city LIKE ?'); params.push(`%${city}%`); }
  if (sector) { where.push('p.sector LIKE ?'); params.push(`%${sector}%`); }
  if (DATE_RE.test(from || '')) { where.push('date(p.created_at) >= ?'); params.push(from); }
  if (DATE_RE.test(to || '')) { where.push('date(p.created_at) <= ?'); params.push(to); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = db.prepare(`SELECT COUNT(*) AS n FROM prospects p ${whereSql}`).get(...params).n;
  const rows = db
    .prepare(
      `SELECT p.*, u.name AS owner_name,
              (SELECT COUNT(*) FROM comments c WHERE c.prospect_id = p.id) AS comments_count
       FROM prospects p
       LEFT JOIN users u ON u.id = p.owner_id
       ${whereSql}
       ORDER BY ${sortCol} ${order}, p.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, (page - 1) * limit);
  res.json({ data: rows, total, page, limit, pages: Math.ceil(total / limit) });
});

// GET /api/prospects/facets : secteurs et villes (ceux du BM seulement pour un BM)
router.get('/facets', (req, res) => {
  const scope = isAdmin(req) ? '' : ` AND owner_id = ${Number(req.user.id)}`;
  const distinct = (col) =>
    db.prepare(`SELECT DISTINCT ${col} AS v FROM prospects WHERE ${col} IS NOT NULL AND ${col} <> ''${scope} ORDER BY ${col} COLLATE NOCASE`)
      .all().map((r) => r.v);
  res.json({ sectors: distinct('sector'), cities: distinct('city') });
});

// Clé de comparaison d'un texte : minuscules, sans accents, lettres et chiffres seulement
function normKey(v) {
  return Array.from(String(v || '').toLowerCase().normalize('NFD'))
    .filter((c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'))
    .join('');
}
// GET /api/prospects/duplicates?phone=&name=&city=&exclude=
// Détection sur TOUTES les fiches, mais un BM ne voit le détail que de ses propres fiches.
router.get('/duplicates', (req, res) => {
  const key = phoneKey(req.query.phone);
  const nameKey = normKey(req.query.name);
  const cityKey = normKey(req.query.city);
  const byName = nameKey.length >= 2 && cityKey.length >= 2;
  if (!key && !byName) return res.json({ duplicates: [] });
  const exclude = Number(req.query.exclude) || 0;
  const rows = db
    .prepare(`SELECT p.id, p.company_name, p.city, p.owner_id, p.contact_phone, p.contact_whatsapp, u.name AS owner_name
              FROM prospects p LEFT JOIN users u ON u.id = p.owner_id
              WHERE p.id <> ?`)
    .all(exclude);
  const duplicates = rows
    .filter((r) => (key && (phoneKey(r.contact_phone) === key || phoneKey(r.contact_whatsapp) === key))
      || (byName && normKey(r.company_name) === nameKey && normKey(r.city) === cityKey))
    .slice(0, 5)
    .map((r) => (isAdmin(req) || r.owner_id === req.user.id
      ? { id: r.id, company_name: r.company_name, city: r.city, owner_name: r.owner_name, mine: true }
      : { id: null, company_name: null, city: null, owner_name: null, mine: false }));
  res.json({ duplicates });
});

// GET /api/prospects/:id (fiche + commentaires + historique)
router.get('/:id', (req, res) => {
  if (!loadAllowed(req, res)) return;
  const prospect = db
    .prepare(`SELECT p.*, u.name AS owner_name, ub.name AS updated_by_name
              FROM prospects p
              LEFT JOIN users u  ON u.id  = p.owner_id
              LEFT JOIN users ub ON ub.id = p.updated_by
              WHERE p.id = ?`)
    .get(Number(req.params.id));
  prospect.comments = db
    .prepare(`SELECT c.id, c.content, c.created_at, c.user_id, u.name AS user_name
              FROM comments c JOIN users u ON u.id = c.user_id
              WHERE c.prospect_id = ? ORDER BY c.created_at DESC, c.id DESC`)
    .all(prospect.id);
  prospect.history = db
    .prepare(`SELECT h.id, h.field, h.old_value, h.new_value, h.created_at, u.name AS user_name
              FROM status_history h LEFT JOIN users u ON u.id = h.user_id
              WHERE h.prospect_id = ? ORDER BY h.id DESC`)
    .all(prospect.id);
  res.json(prospect);
});

// POST /api/prospects (le champ facultatif "observation" devient le premier commentaire)
router.post('/', (req, res) => {
  const { data, errors } = validate(req.body, { partial: false });
  if (errors.length) return res.status(400).json({ error: errors.join(', '), errors });
  if (isAdmin(req)) {
    if (data.owner_id === undefined) data.owner_id = req.user.id;
  } else {
    if (data.qualification_status && data.qualification_status !== 'A_VERIFIER') {
      return res.status(403).json({ error: 'Seul un administrateur peut valider ou rejeter un prospect' });
    }
    data.owner_id = req.user.id; // un BM est toujours le responsable de ses fiches
  }
  data.updated_by = req.user.id;
  const observation = String(req.body.observation || '').trim().slice(0, 2000);
  const keys = Object.keys(data);
  const create = db.transaction(() => {
    const info = db
      .prepare(`INSERT INTO prospects (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
      .run(...keys.map((k) => data[k]));
    if (observation) {
      db.prepare('INSERT INTO comments (prospect_id, user_id, content) VALUES (?, ?, ?)')
        .run(info.lastInsertRowid, req.user.id, observation);
    }
    return info.lastInsertRowid;
  });
  const newId = create();
  res.status(201).json(db.prepare('SELECT * FROM prospects WHERE id = ?').get(newId));
});

// PUT /api/prospects/:id (mise à jour partielle + historique des statuts)
router.put('/:id', (req, res) => {
  const current = loadAllowed(req, res);
  if (!current) return;
  const id = current.id;
  const { data, errors } = validate(req.body, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors.join(', '), errors });
  if (!isAdmin(req)) {
    delete data.owner_id; // un BM ne réassigne pas une fiche
    const q = data.qualification_status;
    if (q !== undefined && q !== current.qualification_status) {
      if (q !== 'A_VERIFIER') {
        return res.status(403).json({ error: 'Seul un administrateur peut valider ou rejeter un prospect' });
      }
      if (current.qualification_status !== 'A_VERIFIER') {
        return res.status(403).json({ error: 'Ce prospect a déjà été qualifié par un administrateur' });
      }
    }
  }
  const keys = Object.keys(data);
  if (!keys.length) return res.status(400).json({ error: 'Aucun champ à modifier' });
  const insertHistory = db.prepare(
    'INSERT INTO status_history (prospect_id, user_id, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)'
  );
  db.transaction(() => {
    db.prepare(
      `UPDATE prospects SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(...keys.map((k) => data[k]), req.user.id, id);
    for (const f of TRACKED) {
      if (data[f] !== undefined && data[f] !== current[f]) {
        insertHistory.run(id, req.user.id, f, current[f], data[f]);
      }
    }
  })();
  const newQ = data.qualification_status;
  if (isAdmin(req) && newQ && newQ !== 'A_VERIFIER' && newQ !== current.qualification_status
      && current.owner_id && current.owner_id !== req.user.id) {
    notify(current.owner_id, id, 'Votre prospect « ' + current.company_name + ' » a été ' + (newQ === 'VALIDE' ? 'validé' : 'rejeté'));
  }
  res.json(db.prepare('SELECT * FROM prospects WHERE id = ?').get(id));
});

// DELETE /api/prospects/:id (administrateur uniquement)
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM prospects WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Prospect introuvable' });
  }
  if (!isAdmin(req)) {
    return res.status(403).json({ error: 'Seul un administrateur peut supprimer un prospect' });
  }
  db.prepare('DELETE FROM prospects WHERE id = ?').run(id);
  res.status(204).end();
});

// POST /api/prospects/:id/comments
router.post('/:id/comments', (req, res) => {
  const p = loadAllowed(req, res);
  if (!p) return;
  const content = String(req.body.content || '').trim();
  if (!content || content.length > 2000) {
    return res.status(400).json({ error: 'Commentaire requis (2000 caractères max)' });
  }
  const info = db
    .prepare('INSERT INTO comments (prospect_id, user_id, content) VALUES (?, ?, ?)')
    .run(p.id, req.user.id, content);
  db.prepare("UPDATE prospects SET updated_at = datetime('now') WHERE id = ?").run(p.id);
  const author = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.id);
  const who = (author && author.name) || 'Un Business Manager';
  if (isAdmin(req)) {
    if (p.owner_id && p.owner_id !== req.user.id && !content.startsWith('Motif de rejet : ')) {
      notify(p.owner_id, p.id, 'Nouveau commentaire de l’administrateur sur « ' + p.company_name + ' »');
    }
  } else if (content.startsWith('Proposition : ')) {
    notifyAdmins(p.id, who + ' propose une qualification pour « ' + p.company_name + ' »');
  } else if (content.startsWith('Demande de suppression : ')) {
    notifyAdmins(p.id, who + ' demande la suppression de « ' + p.company_name + ' »');
  } else {
    notifyAdmins(p.id, who + ' a commenté « ' + p.company_name + ' »');
  }
  res.status(201).json(
    db.prepare(`SELECT c.id, c.content, c.created_at, c.user_id, u.name AS user_name
                FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(info.lastInsertRowid)
  );
});

// DELETE /api/prospects/:id/comments/:commentId (auteur ou admin)
router.delete('/:id/comments/:commentId', (req, res) => {
  const p = loadAllowed(req, res);
  if (!p) return;
  const c = db
    .prepare('SELECT user_id FROM comments WHERE id = ? AND prospect_id = ?')
    .get(Number(req.params.commentId), p.id);
  if (!c) return res.status(404).json({ error: 'Commentaire introuvable' });
  if (!isAdmin(req) && c.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Action non autorisée' });
  }
  db.prepare('DELETE FROM comments WHERE id = ?').run(Number(req.params.commentId));
  res.status(204).end();
});

module.exports = router;
