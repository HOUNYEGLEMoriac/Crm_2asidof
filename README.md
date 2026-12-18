# CRM interne : 2A SIDOF SERVICES

Application web interne de suivi commercial : prospects, calendrier partagé, clients, devis, contrats, factures et paiements, avec trois espaces (administrateur, assistante de direction, business manager).

## Technologies
- Front : HTML/CSS/JS purs (modules ES, routage par hash), dossier `frontend/`
- Back : Node.js 24, Express 5, SQLite (better-sqlite3), JWT, bcryptjs, dossier `backend/`
- Le serveur Express sert aussi le dossier `frontend/`.

## Rôles
- **Administrateur** : tous les prospects, validation, utilisateurs, journal d'activité, clients, devis, contrats, factures, paiements, calendrier, informations société.
- **Assistante de direction** : calendrier, clients, devis, contrats, factures et paiements (pas de prospects ni statistiques).
- **Business Manager** : ses propres prospects et son calendrier synchronisé ; aucun accès clients/devis/contrats/factures.

## Installation locale
1. `cd backend && npm install`
2. Créer `backend/.env` avec au minimum :
   - `JWT_SECRET=<longue chaîne aléatoire>`
   - optionnel : `PORT` (défaut 3000)
   - optionnel : `DEMO_ADMIN_PASSWORD`, `DEMO_BM_PASSWORD`, `DEMO_ASSISTANTE_PASSWORD` pour créer des comptes et fiches de démonstration au premier démarrage sur une base vide
3. Créer un premier compte administrateur : `node create-user.js "Nom" email@exemple.com MotDePasse admin`
4. Lancer : `npm run dev` (ou `npm start`), puis ouvrir http://localhost:3000

## Déploiement Render
- Service web Node, `rootDir` : `backend`, build `npm install`, start `npm start`.
- Variables d'environnement : `JWT_SECRET` obligatoire ; `DEMO_*` facultatifs pour la démo ; `PORT` fourni par Render.
- **Base éphémère** : sur le plan gratuit, le disque de Render n'est pas persistant : SQLite (`backend/crm.db`) est recréé à chaque redéploiement/redémarrage. Pour des données durables, prévoir un disque persistant ou une base externe.
- Les informations de la société se renseignent après le déploiement dans l'écran administrateur « Société » (clés `settings` `company_*`).

## Sécurité
- `.env`, `*.db`, `*.db-wal`, `*.db-shm` et `node_modules/` ne sont jamais versionnés (`.gitignore`).
- Choisir de vrais mots de passe avant toute mise en ligne.
- Limites connues : pas de temps réel, pas de vue semaine du calendrier, JWT non révocable, token en localStorage, CORS ouvert, CSP désactivée (documentées dans le rapport).
