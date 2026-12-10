const router = require('express').Router();
const db = require('../db');
const { auth } = require('../middleware/auth');

router.use(auth);

function readList(k) {
  try {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
    const a = JSON.parse((r && r.value) || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}

router.get('/', (req, res) => res.json({ sectors: readList('sectors'), cities: readList('cities') }));

module.exports = router;
