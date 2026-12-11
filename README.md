# API Miamzy

TypeScript, exécuté directement par Node.js 22.18 ou plus récent (pas de build), avec `node:sqlite` intégré.

## Lancer l'API

```bash
npm install
cp .env.example .env   # puis remplir JWT_SECRET et SEED_PASSWORD (voir « Secrets »)
npm start              # http://localhost:3000, crée et remplit miamzy.db au premier lancement
```

Pour repartir d'une base neuve : supprimer `miamzy.db`.

## Lancer les tests

```bash
npm test            # tous les tests, TP 1 et bloc 2, sur une base en mémoire, sans lancer le serveur
npm run typecheck   # vérification des types avec tsc
```

`npm test` n'a besoin ni de `.env` ni du serveur : il crée une base en mémoire, tire au hasard une clé de signature et un mot de passe pour les comptes du jeu de données, et rejoue chaque attaque du bloc 2 (jeton absent, falsifié ou d'un autre algorithme, commande d'un autre, route d'un autre rôle, force brute, assignation de masse, injection SQL, jeton partenaire hors de son périmètre ou révoqué) en vérifiant le code d'erreur et que rien n'a changé en base.

## Comptes de démo

Au premier lancement, 20 comptes sont créés, tous avec le mot de passe `SEED_PASSWORD` de votre `.env` :

| Compte | Rôle |
| --- | --- |
| `user1@miamzy.test` à `user18@miamzy.test` | client |
| `user19@miamzy.test` | livreur |
| `user20@miamzy.test` | admin |

Se connecter pour obtenir un jeton (valable 15 min) :

```bash
set -a; . ./.env; set +a   # charge SEED_PASSWORD dans le shell
TOKEN=$(curl -s -X POST localhost:3000/v1/auth/login -H "Content-Type: application/json" \
  -d "{\"email\":\"user1@miamzy.test\",\"password\":\"$SEED_PASSWORD\"}" | node -pe "JSON.parse(require('fs').readFileSync(0)).accessToken")
```

Créer son propre compte client (le rôle est toujours `client`, quoi que dise le corps) :

```bash
curl -X POST localhost:3000/v1/auth/register -H "Content-Type: application/json" \
  -d '{"firstName":"Lina","email":"lina@exemple.test","phone":"0611223344","password":"un-mot-de-passe-long"}'
```

Émettre un jeton partenaire en lecture seule sur le restaurant 5 (avec le jeton de `user20`, rangé dans `ADMIN_TOKEN`), puis le révoquer avec l'`id` renvoyé :

```bash
curl -X POST localhost:3000/v1/admin/partner-tokens -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"partner":"StatResto","restaurantId":5}'
curl -X DELETE localhost:3000/v1/admin/partner-tokens/1 -H "Authorization: Bearer $ADMIN_TOKEN"
```

## Secrets

Aucun secret n'est dans le dépôt : chacun crée son propre `.env` (ignoré par Git) à partir de `.env.example`, qui ne contient que les noms.

- `JWT_SECRET` : clé de signature des jetons, au moins 32 caractères aléatoires, sinon le serveur refuse de démarrer. À générer, jamais à inventer :
  `openssl rand -base64 48` ou `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`.
- `SEED_PASSWORD` : mot de passe des 20 comptes créés au premier lancement (`user1@miamzy.test` à `user20@miamzy.test`, dont le livreur 19 et l'admin 20), 12 caractères au moins. Choisi par chacun, il ne sert qu'à sa base locale.

En production, ces valeurs sont des variables d'environnement de l'hébergeur ; si elles doivent être partagées, c'est par un gestionnaire de mots de passe, jamais par Git ni par messagerie. Une base créée avant l'étape 9 du bloc 2 garde les anciens mots de passe : la supprimer.

Le contrat est dans [openapi.yaml](openapi.yaml) (lisible sur https://editor.swagger.io), les choix dans [DECISIONS.md](DECISIONS.md).

## Écran d'autorisation (démo du bonus)

Un client autorise lui-même l'application StatResto à lire ses commandes, puis retire son accord. Dans deux terminaux :

```bash
npm start              # l'API, port 3000
npm run demo:partner   # StatResto, l'application partenaire de démonstration, port 4000
```

1. Ouvrir http://localhost:4000 et cliquer « Connecter mon compte Miamzy ».
2. Sur la page de Miamzy, taper `user1@miamzy.test` et `SEED_PASSWORD`, puis « Autoriser » (ou « Refuser »).
3. StatResto affiche les commandes de ce client.
4. Le client retire son accord (avec son propre jeton `$TOKEN`), puis « Relire » sur StatResto renvoie un refus :

```bash
curl localhost:3000/v1/authorizations -H "Authorization: Bearer $TOKEN"
curl -X DELETE localhost:3000/v1/authorizations/1 -H "Authorization: Bearer $TOKEN"
```

## Exemples

Toutes les routes sauf l'inscription et la connexion demandent un jeton (`$TOKEN`, voir « Comptes de démo ») :

```bash
curl localhost:3000/v1/orders?limit=5 -H "Authorization: Bearer $TOKEN"
curl localhost:3000/v1/orders/1 -H "Authorization: Bearer $TOKEN"
curl localhost:3000/v1/users/1 -H "Authorization: Bearer $TOKEN"
curl "localhost:3000/v1/restaurants?q=piz" -H "Authorization: Bearer $TOKEN"
curl -X POST localhost:3000/v1/restaurants/1/orders -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"items":[{"dishId":1,"quantity":2}],"promoCode":"BIENVENUE10"}'
curl -X POST localhost:3000/v1/orders/1/payments -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: 3f1c9a2e-0000-4000-8000-000000000001"
```

Rafale de 200 requêtes (étape 6 du TP 1) :

```bash
for i in $(seq 1 200); do curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/v1/orders -H "Authorization: Bearer $TOKEN"; done | sort | uniq -c
```
