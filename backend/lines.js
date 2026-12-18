'use strict';
// Calcul et validation des lignes de facture (même règles que les devis).
const s = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
function calcLine(l) {
  const ht = Math.round(l.quantity * l.unit_price * (1 - l.discount / 100));
  const tva = Math.round(ht * l.vat_rate / 100);
  return { ht, tva, ttc: ht + tva };
}
function parseItems(arr, what) {
  if (!Array.isArray(arr) || !arr.length) return { error: 'Ajoutez au moins une ligne ' + what + '.' };
  if (arr.length > 60) return { error: 'Trop de lignes (60 maximum).' };
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const l = arr[i] || {};
    const n = 'Ligne ' + (i + 1) + ' : ';
    const description = s(l.description, 250);
    const quantity = Math.round(Number(l.quantity) * 100) / 100;
    const unit_price = Math.round(Number(l.unit_price));
    const discount = Number(l.discount == null || l.discount === '' ? 0 : l.discount);
    const vat_rate = Number(l.vat_rate == null || l.vat_rate === '' ? 18 : l.vat_rate);
    if (!description) return { error: n + 'la désignation est obligatoire.' };
    if (!(quantity > 0) || quantity > 1000000) return { error: n + 'quantité invalide.' };
    if (!Number.isFinite(unit_price) || unit_price < 0 || unit_price > 1e12) return { error: n + 'prix unitaire invalide.' };
    if (!(discount >= 0 && discount <= 100)) return { error: n + 'la remise doit être comprise entre 0 et 100 %.' };
    if (!(vat_rate >= 0 && vat_rate <= 100)) return { error: n + 'la TVA doit être comprise entre 0 et 100 %.' };
    items.push({ description, quantity, unit_price, discount, vat_rate });
  }
  return { items };
}
function totals(items) {
  let ht = 0, tva = 0;
  items.forEach((l) => { const c = calcLine(l); ht += c.ht; tva += c.tva; });
  return { ht, tva, ttc: ht + tva };
}
module.exports = { calcLine, parseItems, totals };
