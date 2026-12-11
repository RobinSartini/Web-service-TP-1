# API Miamzy

TypeScript, exécuté directement par Node.js 22.18 ou plus récent (pas de build), avec `node:sqlite` intégré.

```bash
npm install
cp .env.example .env   # puis remplir les deux valeurs ci-dessous
npm start           # http://localhost:3000, crée et remplit miamzy.db au premier lancement
npm test            # tests sur une base en mémoire, sans lancer le serveur
npm run typecheck   # vérification des types avec tsc
```

Pour repartir d'une base neuve : supprimer `miamzy.db`.

## Secrets

Aucun secret n'est dans le dépôt : chacun crée son propre `.env` (ignoré par Git) à partir de `.env.example`, qui ne contient que les noms.

- `JWT_SECRET` : clé de signature des jetons, au moins 32 caractères aléatoires, sinon le serveur refuse de démarrer. À générer, jamais à inventer :
  `openssl rand -base64 48` ou `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`.
- `SEED_PASSWORD` : mot de passe des 20 comptes créés au premier lancement (`user1@miamzy.test` à `user20@miamzy.test`, dont le livreur 19 et l'admin 20), 12 caractères au moins. Choisi par chacun, il ne sert qu'à sa base locale.

En production, ces valeurs sont des variables d'environnement de l'hébergeur ; si elles doivent être partagées, c'est par un gestionnaire de mots de passe, jamais par Git ni par messagerie. Une base créée avant l'étape 9 du bloc 2 garde les anciens mots de passe : la supprimer.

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
