'use strict';
const express = require('express');
const db = require('../db');
const QRCode = require('qrcode');

const apiRouter = express.Router();
const pageRouter = express.Router();

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
const fr = (d) => String(d || '').split('-').reverse().join('/');

function baseUrl(req) {
  return process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || (req.protocol + '://' + req.get('host'));
}
function loadInvoice(code) {
  const c = String(code || '').trim();
  if (!c) return null;
  return db.prepare('SELECT * FROM invoices WHERE verify_code = ?').get(c);
}
function invoiceData(inv) {
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE invoice_id = ?').get(inv.id).n;
  let client = null, company = null;
  try { client = inv.snap_client ? JSON.parse(inv.snap_client) : null; } catch (e) { client = null; }
  try { company = inv.snap_company ? JSON.parse(inv.snap_company) : null; } catch (e) { company = null; }
  return {
    id: inv.id,
    number: inv.number,
    issue_date: inv.issue_date,
    due_date: inv.due_date,
    status: inv.status,
    cancelled: inv.status === 'annulee',
    cancel_reason: inv.cancel_reason || '',
    total_ht: inv.total_ht,
    total_tva: inv.total_tva,
    total_ttc: inv.total_ttc,
    paid,
    balance: Math.max(0, inv.total_ttc - paid),
    client: client ? { name: client.name, city: client.city, ifu: client.ifu } : null,
    company: company ? { name: company.name } : null
  };
}

apiRouter.get('/:code', (req, res) => {
  const inv = loadInvoice(req.params.code);
  if (!inv) return res.status(404).json({ valid: false, error: 'Code de vérification inconnu' });
  res.json({ valid: true, invoice: invoiceData(inv) });
});

apiRouter.get('/:code/qr.svg', async (req, res) => {
  const inv = loadInvoice(req.params.code);
  if (!inv) return res.status(404).end();
  const url = baseUrl(req) + '/verify/' + inv.verify_code;
  try {
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 140 });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(svg);
  } catch (e) {
    res.status(500).end();
  }
});

pageRouter.get('/:code', (req, res) => {
  const inv = loadInvoice(req.params.code);
  if (!inv) {
    res.status(404).send('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Vérification de facture</title><style>body{font-family:Arial,sans-serif;background:#f5f8f3;color:#0a1008;margin:0;padding:32px}.card{max-width:620px;margin:0 auto;background:#fff;border:1px solid #ddd;border-radius:16px;padding:28px}.bad{background:#fde8e8;color:#a12222;padding:14px 18px;border-radius:12px;font-weight:700}</style></head><body><div class="card"><div class="bad">Code de vérification inconnu</div><p>Ce code ne correspond à aucune facture enregistrée chez 2A SIDOF SERVICES.</p></div></body></html>');
    return;
  }
  const d = invoiceData(inv);
  const ok = d.cancelled
    ? '<div class="warn">Facture annulée' + (d.cancel_reason ? ' — ' + esc(d.cancel_reason) : '') + '</div>'
    : '<div class="ok">Facture authentique</div>';
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vérification ${esc(d.number || '')}</title><style>
body{font-family:Arial,sans-serif;background:#f5f8f3;color:#0a1008;margin:0;padding:24px}
.card{max-width:680px;margin:0 auto;background:#fff;border:1px solid #ddd;border-radius:16px;padding:26px}
h1{font-size:22px;margin:0 0 4px;color:#157a00}
.ok{background:#e6f7e1;color:#157a00;padding:14px 18px;border-radius:12px;font-weight:700;margin:16px 0}
.warn{background:#fff4e0;color:#8a5a00;padding:14px 18px;border-radius:12px;font-weight:700;margin:16px 0}
table{width:100%;border-collapse:collapse;margin-top:14px}td{padding:8px 0;border-bottom:1px solid #eee;vertical-align:top}
td.k{color:#555;width:42%}.muted{color:#666;font-size:13px}
</style></head><body><div class="card">
<h1>Vérification de facture</h1>
<p class="muted">2A SIDOF SERVICES — contrôle d'authenticité</p>
${ok}
<table>
<tr><td class="k">Numéro de facture</td><td><strong>${esc(d.number || '—')}</strong></td></tr>
<tr><td class="k">Date d'émission</td><td>${esc(fr(d.issue_date))}</td></tr>
<tr><td class="k">Échéance</td><td>${esc(fr(d.due_date))}</td></tr>
<tr><td class="k">Client</td><td>${esc(d.client && d.client.name ? d.client.name : '—')}</td></tr>
<tr><td class="k">Montant TTC</td><td><strong>${esc(money(d.total_ttc))}</strong></td></tr>
<tr><td class="k">Déjà payé</td><td>${esc(money(d.paid))}</td></tr>
<tr><td class="k">Reste à payer</td><td>${esc(money(d.balance))}</td></tr>
<tr><td class="k">Statut</td><td>${d.cancelled ? 'Annulée' : (d.balance <= 0 ? 'Payée' : 'Émise')}</td></tr>
</table>
<p class="muted" style="margin-top:18px">Cette page confirme que la facture a bien été émise par 2A SIDOF SERVICES. Code de vérification : ${esc(inv.verify_code)}</p>
</div></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

module.exports = { apiRouter, pageRouter };
