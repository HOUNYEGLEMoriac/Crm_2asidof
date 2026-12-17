'use strict';
// Informations de la société (table settings, clés company_*), « À compléter » par défaut.
const db = require('./db');
module.exports = function company() {
  const o = {};
  for (const k of ['name', 'address', 'phone', 'email', 'ifu', 'rccm']) {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get('company_' + k);
    o[k] = r && r.value ? r.value : 'À compléter';
  }
  return o;
};
