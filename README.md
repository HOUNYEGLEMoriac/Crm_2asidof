# CRM Prospects : 2A SIDOF SERVICES

Application interne pour enregistrer et suivre des prospects.
Deux espaces : Business Manager (ses propres fiches) et administrateur (tous les prospects, validation, utilisateurs, journal).

## Technologies
- Front : HTML, CSS et JavaScript purs (dossier `frontend/`)
- Back : Node.js, Express, SQLite (better-sqlite3), JWT et bcrypt (dossier `backend/`)
- Le serveur sert aussi le dossier `frontend/`.

## Installation
1. `cd backend && npm install`
2. Créer `backend/.env` avec au minimum `JWT_SECRET=<longue chaîne aléatoire>`
3. Créer un premier compte administrateur : `node create-user.js "Nom" email@exemple.com MotDePasse admin`
4. Lancer : `npm run dev`, puis ouvrir http://localhost:3000

## Sécurité
Le fichier `.env` et la base `crm.db` ne sont jamais versionnés.
Choisir de vrais mots de passe avant toute mise en ligne.
