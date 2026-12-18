'use strict';
// Test de cohérence : lines.js (factures) doit donner exactement les mêmes montants que le calcul des devis (routes/quotes.js).
// Lancer depuis la racine du dépôt : node backend/test-lines.js
const fs = require('fs');
const path = require('path');
const { calcLine, totals } = require('./lines');
const src = fs.readFileSync(path.join(__dirname, 'routes', 'quotes.js'), 'utf8');
const a = src.indexOf('function calcLine(l) {');
const b = src.indexOf('function parseItems');
if (a < 0 || b < a) { console.log('ECHEC : calcLine introuvable dans quotes.js'); process.exit(1); }
const quoteCalc = new Function(src.slice(a, b) + ' return calcLine;')();
let fail = 0, n = 0;
const eq = (x, y) => x.ht === y.ht && x.tva === y.tva && x.ttc === y.ttc;
const L = (quantity, unit_price, discount, vat_rate) => ({ quantity, unit_price, discount, vat_rate });
function same(l, where) {
  n++;
  const x = calcLine(l), y = quoteCalc(l);
  if (!eq(x, y)) { fail++; console.log('ECART (' + where + ') ligne ' + JSON.stringify(l) + ' factures ' + JSON.stringify(x) + ' devis ' + JSON.stringify(y)); }
}
// Valeurs attendues calculées à la main
const known = [
  [L(1, 1000, 0, 18), { ht: 1000, tva: 180, ttc: 1180 }],
  [L(2, 50000, 0, 0), { ht: 100000, tva: 0, ttc: 100000 }],
  [L(3, 33333, 0, 18), { ht: 99999, tva: 18000, ttc: 117999 }],
  [L(1.5, 1000, 10, 18), { ht: 1350, tva: 243, ttc: 1593 }],
  [L(0.5, 3, 0, 18), { ht: 2, tva: 0, ttc: 2 }],
  [L(4, 2500, 100, 18), { ht: 0, tva: 0, ttc: 0 }],
];
known.forEach(([l, exp], i) => {
  n++;
  const x = calcLine(l);
  if (!eq(x, exp)) { fail++; console.log('ECART valeur attendue #' + (i + 1) + ' : obtenu ' + JSON.stringify(x) + ' attendu ' + JSON.stringify(exp)); }
  same(l, 'cas fixe #' + (i + 1));
});
// 5000 lignes aléatoires (générateur déterministe)
let seed = 20260101;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const discs = [0, 5, 10, 12.5, 33.33, 100];
const vats = [0, 18, 9.5];
for (let i = 0; i < 5000; i++) {
  same(L(Math.round((rnd() * 500 + 0.01) * 100) / 100, Math.round(rnd() * 1000000), discs[Math.floor(rnd() * discs.length)], vats[Math.floor(rnd() * vats.length)]), 'aléatoire #' + i);
}
// Données réelles de la base (lecture seule)
let Database = null;
try { Database = require('./node_modules/better-sqlite3'); } catch (e) { console.log('(base non lue : better-sqlite3 introuvable)'); }
if (Database) {
  const db = new Database(path.join(__dirname, 'crm.db'), { readonly: true });
  const check = (itemsTable, fk, docTable) => {
    const docs = db.prepare('SELECT * FROM ' + docTable).all();
    let lines = 0;
    docs.forEach((d) => {
      const items = db.prepare('SELECT * FROM ' + itemsTable + ' WHERE ' + fk + ' = ?').all(d.id);
      items.forEach((it) => { lines++; n++; const c = calcLine(it); if (c.ht !== it.line_ht || c.tva !== it.line_tva || c.ttc !== it.line_ttc) { fail++; console.log('ECART base ' + itemsTable + ' id ' + it.id); } });
      if (items.length) { n++; const t = totals(items); if (t.ttc !== d.total_ttc || t.ht !== d.total_ht || t.tva !== d.total_tva) { fail++; console.log('ECART total ' + docTable + ' id ' + d.id); } }
    });
    console.log(docTable + ' : ' + docs.length + ' document(s), ' + lines + ' ligne(s) relue(s)');
  };
  check('quote_items', 'quote_id', 'quotes');
  check('invoice_items', 'invoice_id', 'invoices');
  const sig = (items) => JSON.stringify(items.map((i) => [i.description, i.quantity, i.unit_price, i.discount, i.vat_rate]));
  let paired = 0;
  db.prepare('SELECT * FROM invoices WHERE quote_id IS NOT NULL').all().forEach((inv) => {
    const qi = db.prepare('SELECT * FROM quote_items WHERE quote_id = ? ORDER BY position, id').all(inv.quote_id);
    const ii = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position, id').all(inv.id);
    if (sig(qi) === sig(ii)) {
      paired++; n++;
      const q = db.prepare('SELECT total_ttc FROM quotes WHERE id = ?').get(inv.quote_id);
      if (q.total_ttc !== inv.total_ttc) { fail++; console.log('ECART facture ' + inv.id + ' : TTC ' + inv.total_ttc + ' différent du devis ' + q.total_ttc); }
    }
  });
  console.log('factures issues d un devis, lignes identiques : ' + paired);
}
console.log(fail ? 'RESULTAT : ECHEC (' + fail + ' écart(s) sur ' + n + ' comparaisons)' : 'RESULTAT : OK (' + n + ' comparaisons)');
process.exit(fail ? 1 : 0);
