'use strict';
// Dates à l'heure du Bénin (UTC+1, sans changement d'heure), indépendantes du fuseau du serveur.
const OFFSET_MS = 3600000;
const today = () => new Date(Date.now() + OFFSET_MS).toISOString().slice(0, 10);
const addDays = (iso, n) => {
  const a = iso.split('-').map(Number);
  return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10);
};
const fr = (d) => String(d || '').split('-').reverse().join('/');
const nowHM = () => {
  const d = new Date(Date.now() + OFFSET_MS);
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
};
module.exports = { today, addDays, fr, nowHM };
