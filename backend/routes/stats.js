const router = require('express').Router();
const db = require('../db');
const { auth } = require('../middleware/auth');

router.use(auth);
// scope-bm : un Business Manager ne voit que ses propres chiffres
router.use((req, res, next) => {
  if (req.user && req.user.role !== 'admin') {
    Object.defineProperty(req, 'query', {
      value: { ...req.query, owner: String(req.user.id) },
      writable: true,
      configurable: true,
    });
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === 'object' && 'byOwner' in body) body.byOwner = [];
      return json(body);
    };
  }
  next();
});

// GET /api/stats            -> chiffres de toute l'entreprise
// GET /api/stats?owner=<id> -> chiffres d'un seul responsable
router.get('/', (req, res) => {
  let owner = null;
  if (req.query.owner !== undefined && req.query.owner !== '') {
    owner = Number(req.query.owner);
    if (!Number.isInteger(owner) || owner < 1) {
      return res.status(400).json({ error: 'Paramètre owner invalide.' });
    }
  }
  const and = (col) => (owner ? ` AND ${col} = ?` : '');
  const args = owner ? [owner] : [];

  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM prospects WHERE archived = 0${and('owner_id')}`)
    .get(...args).n;

  const qualification = { VALIDE: 0, REJETE: 0, A_VERIFIER: 0 };
  for (const r of db
    .prepare(`SELECT qualification_status s, COUNT(*) n FROM prospects WHERE archived = 0${and('owner_id')} GROUP BY s`)
    .all(...args)) {
    qualification[r.s] = r.n;
  }

  const website = { INCONNU: 0, INEXISTANT: 0, OBSOLETE: 0, FONCTIONNEL: 0, EN_CONSTRUCTION: 0 };
  for (const r of db
    .prepare(`SELECT website_status s, COUNT(*) n FROM prospects WHERE archived = 0${and('owner_id')} GROUP BY s`)
    .all(...args)) {
    website[r.s] = r.n;
  }

  // Toujours global : sert à l'écran de l'admin (activité par Business Manager)
  const byOwner = db
    .prepare(`SELECT u.id, u.name,
                     COUNT(p.id) AS total,
                     COALESCE(SUM(p.qualification_status = 'VALIDE'), 0) AS valides,
                     COALESCE(SUM(p.qualification_status = 'REJETE'), 0) AS rejetes,
                     COALESCE(SUM(p.qualification_status = 'A_VERIFIER'), 0) AS a_verifier
              FROM users u LEFT JOIN prospects p ON p.owner_id = u.id AND p.archived = 0
              GROUP BY u.id ORDER BY total DESC`)
    .all();

  const perDay = db
    .prepare(`SELECT date(created_at) AS day, COUNT(*) AS n FROM prospects
              WHERE archived = 0 AND created_at >= date('now', '-29 days')${and('owner_id')}
              GROUP BY day ORDER BY day`)
    .all(...args);

  const recent = db
    .prepare(`SELECT p.id, p.company_name, p.qualification_status, p.created_at, u.name AS owner_name
              FROM prospects p LEFT JOIN users u ON u.id = p.owner_id
              WHERE archived = 0${and('p.owner_id')}
              ORDER BY p.created_at DESC, p.id DESC LIMIT 5`)
    .all(...args);

  const perMonth = db
    .prepare(`SELECT strftime('%Y-%m', created_at) AS m, COUNT(*) AS n FROM prospects
              WHERE archived = 0 AND created_at >= date('now', 'start of month', '-5 months')${and('owner_id')}
              GROUP BY m ORDER BY m`)
    .all(...args);
  res.json({
    owner,
    total,
    qualification,
    website,
    byOwner,
    perDay,
    perMonth,
    recent,
    validationRate: total ? Math.round((qualification.VALIDE / total) * 100) : 0,
  });
});

module.exports = router;
