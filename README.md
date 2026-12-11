# API Miamzy

TypeScript, exécuté directement par Node.js 22.18 ou plus récent (pas de build), avec `node:sqlite` intégré.

```bash
npm install
cp .env.example .env   # puis JWT_SECRET=$(openssl rand -base64 48)
npm start           # http://localhost:3000, crée et remplit miamzy.db au premier lancement
npm test            # tests sur une base en mémoire, sans lancer le serveur
npm run typecheck   # vérification des types avec tsc
```

Pour repartir d'une base neuve : supprimer `miamzy.db`.

Le contrat est dans [openapi.yaml](openapi.yaml) (lisible sur https://editor.swagger.io), les choix dans [DECISIONS.md](DECISIONS.md).

## Exemples

```bash
curl localhost:3000/v1/orders?limit=5
curl localhost:3000/v1/orders/1
curl localhost:3000/v1/users/1
curl -X POST localhost:3000/v1/restaurants/1/orders -H "Content-Type: application/json" -d '{"userId":1,"items":[{"dishId":1,"quantity":2}],"promoCode":"BIENVENUE10"}'
curl -X POST localhost:3000/v1/orders/1/payments -H "Idempotency-Key: 3f1c9a2e-0000-4000-8000-000000000001"
```

Rafale de 200 requêtes (étape 6) :

```bash
for i in $(seq 1 200); do curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/v1/orders; done | sort | uniq -c
```
