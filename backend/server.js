require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
require('./db'); // initialise la base et les tables
require('./demo-seed'); // comptes de démo si la base est vide (variables DEMO_*)
const { trackProspects } = require('./activity');
const { auth } = require('./middleware/auth');
// L'assistante n'a accès ni aux prospects ni aux statistiques commerciales
const noAssistante = (req, res, next) =>
  req.user && req.user.role === 'assistante' ? res.status(403).json({ error: 'Accès refusé' }) : next();

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET manquant dans .env');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
// CSP désactivée pour l'instant (scripts externes type Chart.js) : à durcir avant la production
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/prospects', auth, trackProspects, require('./routes/prospects'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/admin', require('./routes/admin-more'));
app.use('/api/calendar', require('./routes/calendar'));
app.use('/api/clients', require('./routes/clients'));
app.use('/api/quotes', require('./routes/quotes'));
app.use('/api/contracts', require('./routes/contracts'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/exports', require('./routes/exports'));
app.use('/api/lists', require('./routes/lists'));
app.use('/api', require('./routes/extras'));
app.use('/api/stats', auth, noAssistante, require('./routes/stats'));
const verifyRoutes = require('./routes/verify');
app.use('/api/verify', verifyRoutes.apiRouter);
app.use('/verify', verifyRoutes.pageRouter);

// 404 pour les routes API inconnues
app.use('/api', (req, res) => res.status(404).json({ error: 'Route introuvable' }));

// Front-end
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Gestionnaire d'erreurs global
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Erreur serveur' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`CRM démarré sur http://localhost:${PORT}`));
