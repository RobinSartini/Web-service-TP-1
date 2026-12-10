# Preuves — résultats attendus des étapes 1 à 8

Sorties réelles générées le 2026-11-20T11:12:59Z contre l'API lancée avec `npm start` sur une base neuve.

## Étape 1 — Les cinq routes qui marchent

Contenu de la base (au moins 20 restaurants et 5 000 commandes) :
```text
┌─────────┬─────────────┬───────────┬──────────────┐
│ (index) │ restaurants │ commandes │ utilisateurs │
├─────────┼─────────────┼───────────┼──────────────┤
│ 0       │ 20          │ 5000      │ 20           │
└─────────┴─────────────┴───────────┴──────────────┘
```

### Lister les commandes
```http
$ curl http://127.0.0.1:3000/v1/orders?limit=3
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:12:59 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 364

{"data":[{"id":1,"status":"pending","restaurantId":1,"userId":1,"totalCents":2986,"createdAt":"2026-10-16T17:52:55.886Z"},{"id":2,"status":"pending","restaurantId":2,"userId":2,"totalCents":3338,"createdAt":"2026-10-16T18:02:55.886Z"},{"id":3,"status":"pending","restaurantId":3,"userId":3,"totalCents":3822,"createdAt":"2026-10-16T18:12:55.886Z"}],"nextCursor":3}
...
```

### Consulter une commande
```http
$ curl http://127.0.0.1:3000/v1/orders/1
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:12:59 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 272

{"id":1,"status":"pending","restaurant":{"id":1,"name":"Restaurant 1"},"user":{"id":1,"firstName":"Sarah"},"items":[{"dishId":4,"name":"Ramen","quantity":2,"unitPriceCents":1493}],"discountCents":0,"promoCode":null,"totalCents":2986,"createdAt":"2026-10-16T17:52:55.886Z"}
```

### Créer une commande (201 + Location, pas un simple 200)
```http
$ curl -X POST http://127.0.0.1:3000/v1/restaurants/1/orders -H Content-Type: application/json -d {"userId":1,"items":[{"dishId":1,"quantity":2}]}
HTTP/1.1 201 Created
content-type: application/json
location: /v1/orders/5001
Content-Length: 276
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"id":5001,"status":"pending","restaurant":{"id":1,"name":"Restaurant 1"},"user":{"id":1,"firstName":"Sarah"},"items":[{"dishId":1,"name":"Burger","quantity":2,"unitPriceCents":1287}],"discountCents":0,"promoCode":null,"totalCents":2574,"createdAt":"2026-11-20T11:13:00.050Z"}
```

### Payer une commande
```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/1/payments -H Idempotency-Key: demo-etape-1
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 99

{"id":1,"orderId":1,"amountCents":2986,"status":"succeeded","createdAt":"2026-11-20T11:13:00.139Z"}
```

### Consulter le profil d'un utilisateur
```http
$ curl http://127.0.0.1:3000/v1/users/1
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 67

{"id":1,"firstName":"Sarah","createdAt":"2026-11-20T11:12:55.886Z"}
```

## Étape 2 — Des erreurs qui disent la vérité

Trois erreurs différentes, la même forme `{ error: { code, message } }`.

### Commande inexistante : 404
```http
$ curl http://127.0.0.1:3000/v1/orders/999999
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

### Panier vide : 422 avec ce qu'il faut corriger
```http
$ curl -X POST http://127.0.0.1:3000/v1/restaurants/1/orders -H Content-Type: application/json -d {"userId":1,"items":[]}
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 119

{"error":{"code":"EMPTY_CART","message":"items doit contenir au moins un plat : [{ \"dishId\": 1, \"quantity\": 2 }]"}}
```

### JSON illisible : 400, jamais 500
```http
$ curl -X POST http://127.0.0.1:3000/v1/restaurants/1/orders -H Content-Type: application/json -d { pas du json
HTTP/1.1 400 Bad Request
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 94

{"error":{"code":"INVALID_JSON","message":"Le corps de la requête n'est pas un JSON valide"}}
```

## Étape 3 — Une liste qui ne déborde jamais

### Demande de 100 000 éléments
```text
$ curl "http://127.0.0.1:3000/v1/orders?limit=100000"
éléments reçus : 100
premier id : 1 | dernier id : 100
nextCursor : 100
```

### Sans paramètre : une page de 20, puis la page suivante avec le curseur
```text
GET /v1/orders -> éléments : 20 | ids 1 à 20 | nextCursor : 20
GET /v1/orders?cursor=20 -> éléments : 20 | ids 21 à 40 | nextCursor : 40
```

### Requête envoyée à la base (src/app.ts)
```sql
SELECT id, status, restaurant_id, user_id, total_cents, created_at
FROM orders WHERE id > ? ORDER BY id LIMIT ?
-- paramètres pour limit=100000 : cursor = 0, LIMIT = 100
```

Plan d'exécution SQLite (la base parcourt la clé primaire à partir du curseur, elle ne lit pas toute la table) :
```text
┌─────────┬────┬────────┬─────────┬─────────────────────────────────────────────────────┐
│ (index) │ id │ parent │ notused │ detail                                              │
├─────────┼────┼────────┼─────────┼─────────────────────────────────────────────────────┤
│ 0       │ 4  │ 0      │ 196     │ 'SEARCH orders USING INTEGER PRIMARY KEY (rowid>?)' │
└─────────┴────┴────────┴─────────┴─────────────────────────────────────────────────────┘
```

## Étape 4 — Un paiement qu'on peut rejouer

### Le même paiement envoyé 3 fois avec la même clé : 3 réponses identiques
**Envoi 1**

```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/2/payments -H Idempotency-Key: 7b0e9c1a-cle-commande-2
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 99

{"id":2,"orderId":2,"amountCents":3338,"status":"succeeded","createdAt":"2026-11-20T11:13:00.772Z"}
```

**Envoi 2**

```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/2/payments -H Idempotency-Key: 7b0e9c1a-cle-commande-2
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 99

{"id":2,"orderId":2,"amountCents":3338,"status":"succeeded","createdAt":"2026-11-20T11:13:00.772Z"}
```

**Envoi 3**

```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/2/payments -H Idempotency-Key: 7b0e9c1a-cle-commande-2
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 99

{"id":2,"orderId":2,"amountCents":3338,"status":"succeeded","createdAt":"2026-11-20T11:13:00.772Z"}
```

### Une clé différente crée bien un nouveau paiement
```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/3/payments -H Idempotency-Key: 4d2f8e6b-cle-commande-3
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 99

{"id":3,"orderId":3,"amountCents":3822,"status":"succeeded","createdAt":"2026-11-20T11:13:01.001Z"}
```

### Un paiement sans clé est refusé avec un message clair
```http
$ curl -X POST http://127.0.0.1:3000/v1/orders/4/payments
HTTP/1.1 400 Bad Request
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:01 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 170

{"error":{"code":"IDEMPOTENCY_KEY_REQUIRED","message":"L'en-tête Idempotency-Key est obligatoire (un UUID généré par le client, réutilisé à chaque nouvel essai)"}}
```

### Contenu de la table des paiements : un seul paiement pour la commande 2
```text
┌─────────┬────┬──────────┬───────────────────────────┬──────────────┬────────────────────────────┐
│ (index) │ id │ order_id │ idempotency_key           │ amount_cents │ created_at                 │
├─────────┼────┼──────────┼───────────────────────────┼──────────────┼────────────────────────────┤
│ 0       │ 1  │ 1        │ 'demo-etape-1'            │ 2986         │ '2026-11-20T11:13:00.139Z' │
│ 1       │ 2  │ 2        │ '7b0e9c1a-cle-commande-2' │ 3338         │ '2026-11-20T11:13:00.772Z' │
│ 2       │ 3  │ 3        │ '4d2f8e6b-cle-commande-3' │ 3822         │ '2026-11-20T11:13:01.001Z' │
└─────────┴────┴──────────┴───────────────────────────┴──────────────┴────────────────────────────┘
```

## Étape 5 — Un profil sans fuite

### Champs de la table users en base
```text
┌─────────┬─────────────────┬───────────┐
│ (index) │ name            │ type      │
├─────────┼─────────────────┼───────────┤
│ 0       │ 'id'            │ 'INTEGER' │
│ 1       │ 'first_name'    │ 'TEXT'    │
│ 2       │ 'email'         │ 'TEXT'    │
│ 3       │ 'phone'         │ 'TEXT'    │
│ 4       │ 'password_hash' │ 'TEXT'    │
│ 5       │ 'created_at'    │ 'TEXT'    │
└─────────┴─────────────────┴───────────┘
```

### Ligne en base de l'utilisateur 1
```text
┌─────────┬────┬────────────┬─────────────────────┬──────────────────┬─────────────────────────────────────────────────────────────────────────────────────────────────────┬────────────────────────────┐
│ (index) │ id │ first_name │ email               │ phone            │ password_hash                                                                                       │ created_at                 │
├─────────┼────┼────────────┼─────────────────────┼──────────────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────┼────────────────────────────┤
│ 0       │ 1  │ 'Sarah'    │ 'user1@miamzy.test' │ '06 00 00 00 01' │ '5a2bf8263460ffbcf4fe837845ac8f75:fdb03c8e4c66e8f5e321493bc8a367d58da887cb0a1215c1d94053ce262725d0' │ '2026-11-20T11:12:55.886Z' │
└─────────┴────┴────────────┴─────────────────────┴──────────────────┴─────────────────────────────────────────────────────────────────────────────────────────────────────┴────────────────────────────┘
```

### Réponse du profil : ni e-mail, ni téléphone, ni mot de passe
```http
$ curl http://127.0.0.1:3000/v1/users/1
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:13:01 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 67

{"id":1,"firstName":"Sarah","createdAt":"2026-11-20T11:12:55.886Z"}
```

### La commande n'embarque pas l'utilisateur complet
```text
champ user de GET /v1/orders/1 : {"id":1,"firstName":"Sarah"}
```

## Étape 6 — Un compteur à l'entrée

Avant la boucle, on attend 61 secondes : la fenêtre du compteur repart de zéro, et les requêtes des étapes précédentes ne faussent pas le résultat. L'étape 7 est faite ensuite depuis l'autre adresse (::1), qui n'est pas bloquée.

### Boucle de 200 requêtes depuis le même client (127.0.0.1)
```text
$ for i in $(seq 1 200); do curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/v1/orders; done | sort | uniq -c
     60 200
    140 429
```

### La réponse 429 indique dans combien de temps réessayer
```http
$ curl http://127.0.0.1:3000/v1/orders/1
HTTP/1.1 429 Too Many Requests
content-type: application/json
retry-after: 53
Content-Length: 110
Date: Fri, 20 Nov 2026 11:14:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"RATE_LIMITED","message":"Limite de 60 requêtes par minute atteinte, réessayez plus tard"}}
```

### Un deuxième client (::1, autre adresse) n'est pas bloqué pendant ce temps
```http
$ curl http://[::1]:3000/v1/users/1
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 20 Nov 2026 11:14:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 67

{"id":1,"firstName":"Sarah","createdAt":"2026-11-20T11:12:55.886Z"}
```

Une requête refusée ne touche pas la base : le compteur est le premier middleware de `src/app.ts` (`app.use('*', ...)`), il répond 429 avant qu'aucune route, donc aucune requête SQL, ne soit exécutée.

## Étape 7 — Une évolution sans casse

### La même commande sans code promo (comportement inchangé)
```http
$ curl -X POST http://[::1]:3000/v1/restaurants/2/orders -H Content-Type: application/json -d {"userId":2,"items":[{"dishId":6,"quantity":3}]}
HTTP/1.1 201 Created
content-type: application/json
location: /v1/orders/5002
Content-Length: 275
Date: Fri, 20 Nov 2026 11:14:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"id":5002,"status":"pending","restaurant":{"id":2,"name":"Restaurant 2"},"user":{"id":2,"firstName":"Hugo"},"items":[{"dishId":6,"name":"Burger","quantity":3,"unitPriceCents":1582}],"discountCents":0,"promoCode":null,"totalCents":4746,"createdAt":"2026-11-20T11:14:09.837Z"}
```

### La même commande avec le code promo BIENVENUE10
```http
$ curl -X POST http://[::1]:3000/v1/restaurants/2/orders -H Content-Type: application/json -d {"userId":2,"items":[{"dishId":6,"quantity":3}],"promoCode":"BIENVENUE10"}
HTTP/1.1 201 Created
content-type: application/json
location: /v1/orders/5003
Content-Length: 286
Date: Fri, 20 Nov 2026 11:14:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"id":5003,"status":"pending","restaurant":{"id":2,"name":"Restaurant 2"},"user":{"id":2,"firstName":"Hugo"},"items":[{"dishId":6,"name":"Burger","quantity":3,"unitPriceCents":1582}],"discountCents":475,"promoCode":"BIENVENUE10","totalCents":4271,"createdAt":"2026-11-20T11:14:09.912Z"}
```

Aucun champ existant n'a été renommé ni supprimé : `discountCents` et `promoCode` sont des ajouts, `totalCents` reste le prix à payer. Le contrat `openapi.yaml` est à jour.

## Étape 8 — Le filet de sécurité

### Tests verts
```text
$ npm test
ok 1 - double paiement : 3 envois avec la même clé = 1 seul paiement, 3 réponses identiques
ok 2 - liste plafonnée : 100 000 demandés, jamais plus de 100, et page suivante
ok 3 - profil sans fuite : ni e-mail, ni téléphone, ni mot de passe, même via une commande
ok 4 - 404 sur une commande inexistante, au format d'erreur commun
ok 5 - erreurs de création : JSON illisible = 400, panier vide = 422, même forme
ok 6 - création : 201 + Location, et le code promo réduit le prix sans changer la commande normale
ok 7 - rate limit : 429 avec Retry-After au-delà de 60/min sans bloquer un autre client
# tests 7
# pass 7
# fail 0
```

### Sabotage volontaire : on retire le plafond de la liste (PAGE_MAX = 100 devient 100000)
```text
$ npm test
ok 1 - double paiement : 3 envois avec la même clé = 1 seul paiement, 3 réponses identiques
not ok 2 - liste plafonnée : 100 000 demandés, jamais plus de 100, et page suivante
ok 3 - profil sans fuite : ni e-mail, ni téléphone, ni mot de passe, même via une commande
ok 4 - 404 sur une commande inexistante, au format d'erreur commun
ok 5 - erreurs de création : JSON illisible = 400, panier vide = 422, même forme
ok 6 - création : 201 + Location, et le code promo réduit le prix sans changer la commande normale
ok 7 - rate limit : 429 avec Retry-After au-delà de 60/min sans bloquer un autre client
# tests 7
# pass 6
# fail 1
```

Le test de la liste plafonnée devient rouge : la protection est bien surveillée. Le plafond a été remis à 100 juste après.
