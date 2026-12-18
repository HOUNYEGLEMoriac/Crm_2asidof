'use strict';
const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { log } = require('../activity');
const { today } = require('../dates');
const router = express.Router();
router.use(auth);
router.use((req, res, next) => {
  if (req.user.role === 'admin' || req.user.role === 'assistante') return next();
  res.status(403).json({ error: 'Accès réservé à l’administration.' });
});

const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
const sendCsv = (res, filename, columns, rows) => {
  const lines = [columns.map(cell).join(';')].concat(rows.map((r) => r.map(cell).join(';')));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
};
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = { especes: 'Espèces', virement: 'Virement', mobile_money: 'Mobile Money', cheque: 'Chèque' };

router.get('/clients.csv', (req, res) => {
  const st = ['actif', 'archive', 'all'].includes(req.query.status) ? req.query.status : 'all';
  let rows = db.prepare('SELECT * FROM clients ORDER BY name COLLATE NOCASE').all();
  if (st !== 'all') rows = rows.filter((r) => r.status === st);
  const columns = ['ID', 'Nom', 'Type', 'Contact', 'E-mail', 'Téléphone', 'WhatsApp', 'Adresse', 'Ville', 'Pays', 'IFU', 'Statut', 'Créé le'];
  const table = rows.map((r) => [
    r.id, r.name, r.type === 'particulier' ? 'Particulier' : 'Entreprise', r.contact_name || '',
    r.email || '', r.phone || '', r.whatsapp || '', r.address || '', r.city || '', r.country || '',
    r.ifu || '', r.status === 'archive' ? 'Archivé' : 'Actif',
    r.created_at ? String(r.created_at).slice(0, 10) : ''
  ]);
  log(req.user, 'export', 'client', null, rows.length + ' client(s)', 'CSV');
  sendCsv(res, 'clients.csv', columns, table);
});

router.get('/invoices.csv', (req, res) => {
  const t = today();
  const st = String(req.query.status || '');
  const LABELS = { brouillon: 'Brouillon', emise: 'Émise', partielle: 'Partiellement payée', payee: 'Payée', en_retard: 'En retard', annulee: 'Annulée', brouillon_annule: 'Brouillon annulé' };
  const disp = (i, paid) => {
    if (i.status === 'brouillon') return 'brouillon';
    if (i.status === 'annulee') return i.number ? 'annulee' : 'brouillon_annule';
    if (paid >= i.total_ttc) return 'payee';
    if (i.due_date < t) return 'en_retard';
    if (paid > 0) return 'partielle';
    return 'emise';
  };
  const sql = 'SELECT i.*, c.name AS client_name, qt.number AS quote_number, (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.invoice_id = i.id) AS paid FROM invoices i JOIN clients c ON c.id = i.client_id LEFT JOIN quotes qt ON qt.id = i.quote_id ORDER BY i.id DESC';
  let rows = db.prepare(sql).all();
  rows.forEach((r) => { r.display_status = disp(r, r.paid); r.balance = r.status === 'emise' ? r.total_ttc - r.paid : 0; });
  if (st === 'annulee') rows = rows.filter((r) => r.display_status === 'annulee' || r.display_status === 'brouillon_annule');
  else if (st && ['brouillon', 'emise', 'partielle', 'payee', 'en_retard'].includes(st)) rows = rows.filter((r) => r.display_status === st);
  const columns = ['ID', 'Numéro', 'Client', 'Objet', 'Émise le', 'Échéance', 'Statut', 'Total HT', 'TVA', 'Total TTC', 'Payé', 'Reste', 'Devis lié'];
  const table = rows.map((r) => [
    r.id, r.number || ('Brouillon #' + r.id), r.client_name, r.subject || '',
    r.issue_date || '', r.due_date || '', LABELS[r.display_status] || r.display_status,
    r.total_ht, r.total_tva, r.total_ttc, r.paid, r.balance, r.quote_number || ''
  ]);
  log(req.user, 'export', 'invoice', null, rows.length + ' facture(s)', 'CSV');
  sendCsv(res, 'factures.csv', columns, table);
});

router.get('/payments.csv', (req, res) => {
  const m = String(req.query.method || '');
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  let sql = 'SELECT p.*, i.number AS invoice_number, c.name AS client_name, u.name AS by_name FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN clients c ON c.id = i.client_id LEFT JOIN users u ON u.id = p.created_by WHERE 1 = 1';
  const args = [];
  if (METHODS[m]) { sql += ' AND p.method = ?'; args.push(m); }
  if (RE_DATE.test(from)) { sql += ' AND p.paid_at >= ?'; args.push(from); }
  if (RE_DATE.test(to)) { sql += ' AND p.paid_at <= ?'; args.push(to); }
  sql += ' ORDER BY p.paid_at DESC, p.id DESC';
  const rows = db.prepare(sql).all(...args);
  const columns = ['ID', 'Date', 'Facture', 'Client', 'Montant', 'Mode', 'Référence', 'Saisi par'];
  const table = rows.map((r) => [r.id, r.paid_at, r.invoice_number || '', r.client_name, r.amount, METHODS[r.method] || r.method, r.reference || '', r.by_name || '']);
  log(req.user, 'export', 'payment', null, rows.length + ' paiement(s)', 'CSV');
  sendCsv(res, 'paiements.csv', columns, table);
});

module.exports = router;
