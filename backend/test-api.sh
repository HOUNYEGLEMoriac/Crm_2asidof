#!/bin/bash
URL=localhost:3000
JSON="Content-Type: application/json"

echo "== 1. Login =="
TOKEN=$(curl -s -X POST $URL/api/auth/login -H "$JSON" \
  -d '{"email":"moriac@entreprise.com","password":"'"$CRM_PASSWORD"'"}' \
  | sed -E 's/.*"token":"([^"]+)".*/\1/')
echo "${TOKEN:0:30}..."
AUTH="Authorization: Bearer $TOKEN"

echo; echo "== 2. Création d'un prospect =="
curl -s -X POST $URL/api/prospects -H "$AUTH" -H "$JSON" \
  -d '{"company_name":"Boulangerie Dupont","sector":"Alimentation","city":"Lyon","website_status":"OBSOLETE","contact_name":"Paul Dupont","contact_email":"paul@dupont.fr"}'

echo; echo; echo "== 3. Passage au statut VALIDE =="
curl -s -X PUT $URL/api/prospects/1 -H "$AUTH" -H "$JSON" \
  -d '{"qualification_status":"VALIDE"}'

echo; echo; echo "== 4. Commentaire =="
curl -s -X POST $URL/api/prospects/1/comments -H "$AUTH" -H "$JSON" \
  -d '{"content":"Rappeler mardi, intéressé par un nouveau site."}'

echo; echo; echo "== 5. Recherche + filtre =="
curl -s "$URL/api/prospects?q=dupont&status=VALIDE" -H "$AUTH"

echo; echo; echo "== 6. Statistiques =="
curl -s $URL/api/stats -H "$AUTH"

echo; echo; echo "== 7. Validation (nom manquant, doit renvoyer 400) =="
curl -s -X POST $URL/api/prospects -H "$AUTH" -H "$JSON" -d '{"city":"Paris"}'

echo; echo; echo "== 8. Sans token (doit renvoyer 401) =="
curl -s $URL/api/prospects
echo
