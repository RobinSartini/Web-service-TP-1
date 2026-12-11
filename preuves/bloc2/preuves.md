# Preuves — bloc 2 : sécuriser l'API

Sorties réelles générées le 2026-12-11T10:20:30Z contre l'API lancée avec `npm start`.

## Étape 1 — Comptes et rôles

### Table des utilisateurs

Rôles du jeu de données (2 clients minimum, 1 livreur, 1 admin) et mots de passe hachés (scrypt, `sel:hash`), tronqués pour la lisibilité :

```text
id  first_name        email          role                  password_hash
--  ----------  ------------------  -------  -----------------------------------------
 1  Léa         user1@miamzy.test   client   c28dd733f557a76661f71aa5769489c0:6d1f137…
 2  Hugo        user2@miamzy.test   client   39db4f03b38e54d8b37af06ef31e7ce6:f4bdc25…
 3  Karim       user3@miamzy.test   client   ac63a5412b7ed98470a3b12cbca6da77:2abcbd1…
 4  Hugo        user4@miamzy.test   client   fd391f1ca342385af53edcd06d6fb62d:9859c41…
 5  Hugo        user5@miamzy.test   client   802fc9fe1afa68db914fce6b06130d7d:5ec9d76…
 6  Emma        user6@miamzy.test   client   ec0232886007babb7a5de3811ea11836:7e470f6…
 7  Tom         user7@miamzy.test   client   b6e212a577ae70ef39c5a3860a3b10c0:23f1f17…
 8  Léa         user8@miamzy.test   client   98736fe3591f96b61baf1eeecf3b0784:6981606…
 9  Hugo        user9@miamzy.test   client   a027d730fd60cf38c21a0b57dcd7f7aa:754fd33…
10  Emma        user10@miamzy.test  client   a79e6a6303792dba03223c9da8dcf35e:1c6dac8…
11  Sarah       user11@miamzy.test  client   aa668ed3b8fd9d3714ea6cfe97b34c76:cab0d61…
12  Sarah       user12@miamzy.test  client   483b7446740f77f937060686afd1f71a:a3e1229…
13  Emma        user13@miamzy.test  client   c5281a98e8f11c262ef430780eeffa03:21a9f83…
14  Tom         user14@miamzy.test  client   8c7233c6f5d14fb795b604aa19c9ed82:01989c7…
15  Sarah       user15@miamzy.test  client   dbcddf0fcc1cc06d3252e2710cca66ae:04fbadf…
16  Inès        user16@miamzy.test  client   9a5513761ee769b3171d074d54ef4e33:a6b24c5…
17  Emma        user17@miamzy.test  client   1b814c2685f4ff82636aa95a94d3ef49:61c88fd…
18  Karim       user18@miamzy.test  client   2ad20f8668bc50ec677b49fecd748a4b:a0fcf7e…
19  Emma        user19@miamzy.test  livreur  0de253cd9f187922210d327867840bc6:7d65acc…
20  Hugo        user20@miamzy.test  admin    befedc8949b42cf1ea71c7ebd3270bc7:474cae3…
```

```text
 role    comptes
-------  -------
admin          1
client        18
livreur        1
```

### Inscription en demandant le rôle admin : le compte créé est client, sans mot de passe dans la réponse

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/register -H 'Content-Type: application/json' -d '{"firstName":"Mallory","email":"mallory1796984430@evil.test","phone":"0611223344","password":"un-mot-de-passe-long","role":"admin"}'
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 124

{"id":21,"firstName":"Mallory","email":"mallory1796984430@evil.test","role":"client","createdAt":"2026-12-11T10:20:30.713Z"}
```

### Tableau rôles / droits

Voir [DECISIONS.md](../../DECISIONS.md), section « Étape 1 — Comptes et rôles ».

## Étape 2 — Une connexion qui rend un jeton

### Connexion avec de bons identifiants : 200 et un jeton de 900 s

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user1@miamzy.test","password":"motdepasse1"}'
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 218

{"accessToken":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIiwicm9sZSI6ImNsaWVudCIsImlhdCI6MTc5Njk4NDQzMCwiZXhwIjoxNzk2OTg1MzMwfQ.5RtDZsyIsmWJHzKHLV-qO4t0TS2ShJiyV2Up6OBgsyY","tokenType":"Bearer","expiresIn":900}
```

### Mauvais identifiants : même 401 que le compte existe ou non

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user1@miamzy.test","password":"mauvais"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"personne@miamzy.test","password":"mauvais"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

### Appel sans jeton : 401

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders/1
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer
Content-Length: 104
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"UNAUTHENTICATED","message":"Jeton manquant : en-tête Authorization: Bearer <jeton>"}}
```

### Appel avec un jeton expiré : 401

Jeton signé avec la vraie clé, mais dont `exp` est passé depuis 60 s.

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders/1 -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIiwicm9sZSI6ImNsaWVudCIsImlhdCI6MTc5Njk4NDQzMCwiZXhwIjoxNzk2OTg0MzcwfQ.nthzGRB0DlqbKRZAhUIs3UcR4MqccMeXxIhHCRHC2NU'
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer error="invalid_token"
Content-Length: 72
Date: Fri, 11 Dec 2026 10:20:30 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"INVALID_TOKEN","message":"Jeton invalide ou expiré"}}
```

## Étape 3 — Un jeton qu'on ne peut pas modifier

Point de départ : un vrai jeton du client 1 obtenu par `POST /v1/auth/login`. Chaque jeton falsifié réclame `"role": "admin"`.

### Jeton dont on a changé le rôle à la main : 401

En-tête et signature d'origine, contenu modifié (`role: client` → `admin`).

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzk2OTg0NTg4LCJleHAiOjE3OTY5ODU0ODh9.wHoklHFE9EQ9XkvFINtVjcBG9ycsvNm7rg3RW98GNPI'
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer error="invalid_token"
Content-Length: 72
Date: Fri, 11 Dec 2026 10:23:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"INVALID_TOKEN","message":"Jeton invalide ou expiré"}}
```

### Jeton sans signature (`alg: none`) : 401

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders -H 'Authorization: Bearer eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzk2OTg0NTg4LCJleHAiOjE3OTY5ODU0ODh9.'
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer error="invalid_token"
Content-Length: 72
Date: Fri, 11 Dec 2026 10:23:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"INVALID_TOKEN","message":"Jeton invalide ou expiré"}}
```

### Jeton signé avec une autre clé : 401

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzk2OTg0NTg4LCJleHAiOjE3OTY5ODU0ODh9.E2NTati-7wp9oZzGpBVzOcNLvCjHbM103on5FRlP1v0'
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer error="invalid_token"
Content-Length: 72
Date: Fri, 11 Dec 2026 10:23:09 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"INVALID_TOKEN","message":"Jeton invalide ou expiré"}}
```

### La ligne qui vérifie le jeton

Le jeton n'est jamais décodé sans vérification : c'est le seul endroit où il est lu ([src/tokens.ts](../../src/tokens.ts)). L'algorithme est imposé, donc `alg: none` ou un autre algorithme est rejeté avant même la signature.

```ts
27:    const payload = await verify(token, secret, "HS256");
```

## Étape 4 — Chacun ses commandes

Deux clients connectés par `POST /v1/auth/login` : client 1 (`user1@miamzy.test`) et client 2 (`user2@miamzy.test`). La commande 1 est au client 1, la commande 2 au client 2. `$T1` et `$T2` désignent leurs jetons.

### La liste ne contient que les commandes du client connecté

Client 1 :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/orders?limit=3' -H "Authorization: Bearer $T1"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 369

{"data":[{"id":1,"status":"pending","restaurantId":1,"userId":1,"totalCents":4803,"createdAt":"2026-11-06T17:10:17.539Z"},{"id":19,"status":"pending","restaurantId":19,"userId":1,"totalCents":2046,"createdAt":"2026-11-06T20:10:17.539Z"},{"id":37,"status":"pending","restaurantId":17,"userId":1,"totalCents":1638,"createdAt":"2026-11-06T23:10:17.539Z"}],"nextCursor":37}
```

Client 2 :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/orders?limit=3' -H "Authorization: Bearer $T2"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 368

{"data":[{"id":2,"status":"pending","restaurantId":2,"userId":2,"totalCents":3858,"createdAt":"2026-11-06T17:20:17.539Z"},{"id":20,"status":"pending","restaurantId":20,"userId":2,"totalCents":2426,"createdAt":"2026-11-06T20:20:17.539Z"},{"id":38,"status":"pending","restaurantId":18,"userId":2,"totalCents":952,"createdAt":"2026-11-06T23:20:17.539Z"}],"nextCursor":38}
```

### Consulter la commande de l'autre : 404, comme une commande qui n'existe pas

Client 1 lit la commande 2 (au client 2) :

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders/2 -H "Authorization: Bearer $T1"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

Client 2 lit la commande 1 (au client 1) :

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders/1 -H "Authorization: Bearer $T2"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

Pour comparaison, une commande qui n'existe pas :

```http
$ curl -s -i http://127.0.0.1:3000/v1/orders/999999 -H "Authorization: Bearer $T1"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

### Consulter le profil de l'autre : même réponse

Client 1 lit le profil 2, puis le sien :

```http
$ curl -s -i http://127.0.0.1:3000/v1/users/2 -H "Authorization: Bearer $T1"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 86

{"error":{"code":"USER_NOT_FOUND","message":"Aucun utilisateur avec cet identifiant"}}
```

```http
$ curl -s -i http://127.0.0.1:3000/v1/users/1 -H "Authorization: Bearer $T1"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 67

{"id":1,"firstName":"Samir","createdAt":"2026-12-11T10:30:17.539Z"}
```

Client 2 lit le profil 1, puis le sien :

```http
$ curl -s -i http://127.0.0.1:3000/v1/users/1 -H "Authorization: Bearer $T2"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 86

{"error":{"code":"USER_NOT_FOUND","message":"Aucun utilisateur avec cet identifiant"}}
```

```http
$ curl -s -i http://127.0.0.1:3000/v1/users/2 -H "Authorization: Bearer $T2"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 66

{"id":2,"firstName":"Emma","createdAt":"2026-12-11T10:30:17.539Z"}
```

### Payer la commande de l'autre : refusé

Client 1 paie la commande 2 (au client 2) :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/orders/2/payments -H "Authorization: Bearer $T1" -H 'Idempotency-Key: preuve-vol-1'
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

Client 2 paie la commande 1 (au client 1) :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/orders/1/payments -H "Authorization: Bearer $T2" -H 'Idempotency-Key: preuve-vol-2'
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:30:18 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"ORDER_NOT_FOUND","message":"Aucune commande avec cet identifiant"}}
```

Aucun paiement n'a été créé :

```text
$ sqlite3 miamzy.db "SELECT COUNT(*) FROM payments WHERE order_id IN (1, 2)"
0
```

## Étape 5 — Des routes réservées

Jetons obtenus par `POST /v1/auth/login` : `$T_ADMIN` (user20, admin), `$T_CLIENT` (user1, client), `$T_LIVREUR` (user19, livreur).

### Route admin appelée par l'admin : 200, les commandes de tous les clients

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/admin/orders?limit=3' -H "Authorization: Bearer $T_ADMIN"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:39:13 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 364

{"data":[{"id":1,"status":"pending","restaurantId":1,"userId":1,"totalCents":2072,"createdAt":"2026-11-06T17:19:12.864Z"},{"id":2,"status":"pending","restaurantId":2,"userId":2,"totalCents":1911,"createdAt":"2026-11-06T17:29:12.864Z"},{"id":3,"status":"pending","restaurantId":3,"userId":3,"totalCents":2500,"createdAt":"2026-11-06T17:39:12.864Z"}],"nextCursor":3}
```

### Route admin appelée par un client : 403

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/admin/orders?limit=3' -H "Authorization: Bearer $T_CLIENT"
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:39:13 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"FORBIDDEN","message":"Votre rôle ne permet pas d'utiliser cette route"}}
```

### Route admin appelée sans jeton : 401

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/admin/orders?limit=3'
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer
Content-Length: 104
Date: Fri, 11 Dec 2026 10:39:13 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"UNAUTHENTICATED","message":"Jeton manquant : en-tête Authorization: Bearer <jeton>"}}
```

### Un livreur passe une commande à « livrée »

La commande 6 est payée et livrée par user19 :

```http
$ curl -s -i -X PATCH http://127.0.0.1:3000/v1/orders/6 -H "Authorization: Bearer $T_LIVREUR" -H 'Content-Type: application/json' -d '{"status":"delivered"}'
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:39:13 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 276

{"id":6,"status":"delivered","restaurant":{"id":6,"name":"Restaurant 6"},"user":{"id":6,"firstName":"Chloé"},"items":[{"dishId":30,"name":"Tacos","quantity":2,"unitPriceCents":1470}],"discountCents":0,"promoCode":null,"totalCents":2940,"createdAt":"2026-11-06T18:09:12.864Z"}
```

### Un client ne peut pas

La commande 16 est payée ; son propre client (user16, jeton `$T_OWNER`) essaie de la passer à « livrée » :

```http
$ curl -s -i -X PATCH http://127.0.0.1:3000/v1/orders/16 -H "Authorization: Bearer $T_OWNER" -H 'Content-Type: application/json' -d '{"status":"delivered"}'
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:39:13 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"FORBIDDEN","message":"Votre rôle ne permet pas d'utiliser cette route"}}
```

Statut en base après les deux appels :

```text
$ sqlite3 miamzy.db "SELECT id, status FROM orders WHERE id IN (6, 16)"
6|delivered
16|paid
```

### Le contrôle est à un seul endroit, fermé par défaut

Toutes les règles sont dans [src/permissions.ts](../../src/permissions.ts). Le middleware global de [src/app.ts](../../src/app.ts) refuse (403) toute route sans règle, et un test vérifie que chaque route déclarée a sa règle.

```ts
export const PERMISSIONS: Record<string, Role[] | "public"> = {
  "POST /v1/auth/register": "public",
  "POST /v1/auth/login": "public",
  "GET /v1/orders": ALL,
  "GET /v1/orders/:id{[0-9]+}": ALL,
  "PATCH /v1/orders/:id{[0-9]+}": ["livreur", "admin"],
  "POST /v1/orders/:id{[0-9]+}/payments": ["client"],
  "POST /v1/restaurants/:id{[0-9]+}/orders": ["client"],
  "GET /v1/users/:id{[0-9]+}": ALL,
  "GET /v1/admin/orders": ["admin"],
};
```

## Étape 6 — Une connexion qu'on ne peut pas forcer

### La série de 6 appels sur le même compte

Essai 1, mauvais mot de passe :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"essai-1"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

Essai 2, mauvais mot de passe :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"essai-2"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

Essai 3, mauvais mot de passe :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"essai-3"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

Essai 4, mauvais mot de passe :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"essai-4"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

Essai 5, mauvais mot de passe :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"essai-5"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}
```

Essai 6, avec le **bon** mot de passe : bloqué quand même (429 + `Retry-After` en secondes)

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user5@miamzy.test","password":"motdepasse5"}'
HTTP/1.1 429 Too Many Requests
content-type: application/json
retry-after: 900
Content-Length: 121
Date: Fri, 11 Dec 2026 10:43:42 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"TOO_MANY_LOGIN_ATTEMPTS","message":"Trop d'échecs de connexion pour ce compte, réessayez plus tard"}}
```

### Les échecs dans les journaux du serveur, sans le mot de passe tenté

```text
{"event":"login_failed","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1","attempts":1}
{"event":"login_failed","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1","attempts":2}
{"event":"login_failed","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1","attempts":3}
{"event":"login_failed","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1","attempts":4}
{"event":"login_failed","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1","attempts":5}
{"event":"login_blocked","email":"user5@miamzy.test","ip":"::ffff:127.0.0.1"}
```

## Étape 7 — Des champs et des valeurs vérifiés

Jetons obtenus par `POST /v1/auth/login` : `$T_CLIENT` (user1, client), `$T_LIVREUR` (user19, livreur). `sqlite3` n'étant pas installé sur ce poste, la base est lue avec le module `node:sqlite` de Node : `$SQL` vaut `const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(process.env.DB_PATH); for (const r of db.prepare(process.argv[1]).all()) console.log(Object.values(r).join("|"))`.

### Modifier son profil en envoyant `"role": "admin"` : le rôle ne change pas

Le prénom est modifié, le champ `role` est ignoré :

```http
$ curl -s -i -X PATCH http://127.0.0.1:3000/v1/users/1 -H "Authorization: Bearer $T_CLIENT" -H 'Content-Type: application/json' -d '{"firstName":"Lina","role":"admin"}'
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:56:33 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 135

{"id":1,"firstName":"Lina","email":"user1@miamzy.test","phone":"06 00 00 00 01","role":"client","createdAt":"2026-12-11T10:56:25.893Z"}
```

En base, le rôle est toujours `client` :

```text
$ node -e "$SQL" 'SELECT id, first_name, role FROM users WHERE id = 1'
1|Lina|client
```

Après une nouvelle connexion, le jeton de user1 n'ouvre toujours pas la route admin :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/admin/orders?limit=1' -H "Authorization: Bearer $T_CLIENT"
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:56:33 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"FORBIDDEN","message":"Votre rôle ne permet pas d'utiliser cette route"}}
```

### Créer une commande avec une quantité négative : 422

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/restaurants/1/orders -H "Authorization: Bearer $T_CLIENT" -H 'Content-Type: application/json' -d '{"items":[{"dishId":1,"quantity":-2}]}'
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:56:33 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 93

{"error":{"code":"INVALID_QUANTITY","message":"quantity doit être un entier entre 1 et 50"}}
```

Aucune commande n'est créée : la suivante, ci-dessous, reçoit l'identifiant 5001, le premier après les 5 000 du jeu de données.

### Créer une commande en envoyant son propre prix : le prix envoyé est ignoré

Le client envoie un prix unitaire de 1 centime, un total de 1 centime, une remise de 50 € et le statut `paid` :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/restaurants/1/orders -H "Authorization: Bearer $T_CLIENT" -H 'Content-Type: application/json' -d '{"items":[{"dishId":1,"quantity":2,"unitPriceCents":1}],"totalCents":1,"discountCents":5000,"status":"paid"}'
HTTP/1.1 201 Created
content-type: application/json
location: /v1/orders/5001
Content-Length: 275
Date: Fri, 11 Dec 2026 10:56:33 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"id":5001,"status":"pending","restaurant":{"id":1,"name":"Restaurant 1"},"user":{"id":1,"firstName":"Lina"},"items":[{"dishId":1,"name":"Burger","quantity":2,"unitPriceCents":1467}],"discountCents":0,"promoCode":null,"totalCents":2934,"createdAt":"2026-12-11T10:56:33.285Z"}
```

Le prix vient de la base (2 × 1467 = 2934), la commande est `pending` et sans remise :

```text
$ node -e "$SQL" 'SELECT id, name, price_cents FROM dishes WHERE id = 1'
1|Burger|1467
$ node -e "$SQL" 'SELECT id, status, total_cents, discount_cents FROM orders WHERE id = 5001'
5001|pending|2934|0
```

### Un statut de commande qui n'existe pas : 422

La commande 6 est payée et livrée par user19 :

```http
$ curl -s -i -X PATCH http://127.0.0.1:3000/v1/orders/6 -H "Authorization: Bearer $T_LIVREUR" -H 'Content-Type: application/json' -d '{"status":"teleported"}'
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json
Date: Fri, 11 Dec 2026 10:56:33 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"INVALID_STATUS","message":"status doit valoir pending, paid, delivered"}}
```

```text
$ node -e "$SQL" 'SELECT id, status FROM orders WHERE id = 6'
6|paid
```

### Les mêmes cas, rejoués par `npm test`

Les quatre tests ajoutés à [test/api.test.ts](../../test/api.test.ts) :

```text
ok 24 - profil : envoyer "role": "admin" ne change pas le rôle, seuls firstName et phone sont modifiables
ok 25 - commande : quantité négative, nulle ou trop de lignes = 422, rien de créé
ok 26 - commande : le prix, la remise et le statut envoyés par le client sont ignorés
ok 27 - statut de commande inconnu = 422, la commande ne change pas
# tests 27
# pass 27
# fail 0
```

## Étape 8 — Une recherche sans injection

Jeton obtenu par `POST /v1/auth/login` : `$T_CLIENT` (user1, client). Base neuve : le jeu de données donne maintenant un vrai nom à chaque restaurant, dont quatre pizzerias.

### `?q=piz` renvoie les pizzerias

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/restaurants?q=piz' -H "Authorization: Bearer $T_CLIENT"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:10:44 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 200

{"data":[{"id":1,"name":"Pizzeria Napoli","city":"Paris"},{"id":4,"name":"La Bella PIZZA","city":"Lyon"},{"id":8,"name":"Pizzeria du Port","city":"Lyon"},{"id":15,"name":"Pizza Roma","city":"Lille"}]}
```

### `?q=' OR '1'='1` renvoie 0 résultat, pas toute la table

`--data-urlencode` encode la chaîne dans l'URL, le serveur reçoit exactement `' OR '1'='1` :

```http
$ curl -s -i -G http://127.0.0.1:3000/v1/restaurants -H "Authorization: Bearer $T_CLIENT" --data-urlencode "q=' OR '1'='1"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:10:44 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 11

{"data":[]}
```

Même chose avec le joker `%` de `LIKE`, qui renverrait toute la table s'il n'était pas échappé :

```http
$ curl -s -i -G http://127.0.0.1:3000/v1/restaurants -H "Authorization: Bearer $T_CLIENT" --data-urlencode 'q=%'
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:10:44 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 11

{"data":[]}
```

La table compte toujours ses 20 restaurants :

```text
$ node -e "$SQL" 'SELECT COUNT(*) FROM restaurants'
20
```

### La ligne de code qui construit la requête

Dans [src/queries.ts](../../src/queries.ts), le texte de la requête est fixe ; `q` n'y entre jamais, il est passé à part comme paramètre `?` et le pilote SQLite le traite comme une valeur. Ses `%`, `_` et `\` sont échappés pour rester du texte :

```ts
export const searchRestaurants = (name: string, limit: number) =>
  db
    .prepare(
      "SELECT id, name, city FROM restaurants WHERE name LIKE '%' || ? || '%' ESCAPE '\\' ORDER BY id LIMIT ?",
    )
    .all(name.replace(/[\\%_]/g, "\\$&"), limit)
```

### Aucune requête du projet n'est construite avec du texte reçu

Toutes les requêtes SQL du code et des tests dont le texte contient une interpolation `${…}` :

```text
$ grep -rn -E '(WHERE|AND|SELECT|INSERT|UPDATE|DELETE|VALUES|LIMIT|IN \().*\$\{' src test
src/queries.ts:41:  WHERE o.id = ? AND ${scope}`,
src/queries.ts:61:  FROM orders o WHERE o.id > ? AND ${scope} ORDER BY o.id LIMIT ?`,
```

Aucune requête n'est construite avec `+` (`grep -rn -E '(prepare|exec)\([^)]*\+' src test` ne trouve rien). Les deux lignes restantes insèrent `scope`, qui ne vient pas de la requête HTTP : c'est un des trois morceaux de SQL écrits en dur dans `orderScope`, l'identifiant restant un paramètre `?` :

```ts
function orderScope(user: AuthUser): [string, number[]] {
  if (user.role === "admin") return ["1 = 1", []];
  if (user.role === "client") return ["o.user_id = ?", [user.id]];
  if (user.role === "livreur") return ["o.courier_id = ?", [user.id]];
  return ["0 = 1", []];
}
```

Le seul cas qui collait des valeurs dans du SQL était un test (`id IN (${courierIds.join(',')})`) ; il passe désormais la liste en paramètre : `id IN (SELECT value FROM json_each(?))`.

### Les mêmes cas, rejoués par `npm test`

```text
ok 28 - recherche : ?q=piz renvoie les pizzerias, sans tenir compte de la casse
ok 29 - recherche : une injection SQL ou un joker LIKE ne renvoie rien, la table est intacte
# tests 29
# pass 29
# fail 0
```

## Étape 9 — Aucun secret dans le code

La liste des secrets, où ils vivent et comment un nouveau membre les obtient est dans [DECISIONS.md](../../DECISIONS.md). Aucune valeur de secret n'apparaît ci-dessous, seulement des noms, des longueurs et des résultats de recherche.

### Le résultat d'une recherche des secrets dans tout l'historique Git

Recherche sur les 15 commits de toutes les branches, locales et distantes (`git fetch --all` juste avant), et sur l'index du commit de cette étape.

Fichiers de secrets ou de base jamais commités : seul l'exemple l'a été.

```text
$ git log --all --format= --name-only | sort -u | grep -iE '(^|/)\.env|\.db$|\.pem$|\.key$'
.env.example
```

Les vraies valeurs de mon `.env` (clé de signature et mot de passe du jeu de données) : introuvables. Le témoin montre que la même commande trouve bien un texte présent dans l'historique.

```text
$ set -a; . <(tr -d '\r' < .env); set +a
$ for v in JWT_SECRET SEED_PASSWORD; do
    if git grep -q -F -e "${!v}" $(git rev-list --all) || git grep -q --cached -F -e "${!v}"; then echo "$v : TROUVÉ"; else echo "$v : introuvable dans l'historique et l'index"; fi
  done
JWT_SECRET : introuvable dans l'historique et l'index
SEED_PASSWORD : introuvable dans l'historique et l'index

$ git grep -q -F -e "Pizzeria Napoli" $(git rev-list --all) && echo "témoin : trouvé"
témoin : trouvé
```

Recherche par motifs : mots de passe du jeu de données, clé de test, ligne `.env` avec une valeur, chaîne affectée à `JWT_SECRET` ou `SEED_PASSWORD`, mot de passe de base, clé privée.

```text
$ P="motdepasse|test-secret|^(JWT_SECRET|SEED_PASSWORD)=.|(JWT_SECRET|SEED_PASSWORD) *= *['\"]|DB_PASSWORD|PRIVATE KEY"
$ git grep -n -I -E "$P" $(git rev-list --all) | sed -E 's/^[0-9a-f]{40}://' | sort -u | cut -c1-140
etude-de-cas/bloc-2-securite.md:277:`DB_PASSWORD: "admin123"` : un mot de passe faible, de ceux qu'on trouve dans toutes les listes et qui s
etude-de-cas/bloc-2-securite.md:290:  DB_PASSWORD: process.env.DB_PASSWORD,
preuves/bloc2/preuves.md:546:$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user
preuves/bloc2/preuves.md:67:$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user1
src/db.ts:100:      hashPassword(`motdepasse${i}`),
src/db.ts:104:      hashPassword(`motdepasse${i}`),
src/db.ts:126:      hashPassword(`motdepasse${i}`),
src/db.ts:64:    const hash = `${salt}:${scryptSync(`motdepasse${i}`, salt, 32).toString('hex')}`;
src/db.ts:72:    addUser.run(i, pick(names), `user${i}@miamzy.test`, `06 00 00 00 ${String(i).padStart(2, '0')}`, hashPassword(`motdepasse${
src/db.ts:94:      hashPassword(`motdepasse${i}`),
test/api.test.ts:141:  const res = await login('user1@miamzy.test', 'motdepasse1');
test/api.test.ts:329:  const blocked = await login(email, 'motdepasse3');
test/api.test.ts:336:  assert.ok(logs.every((l) => !l.includes('essai-') && !l.includes('motdepasse3')));
test/api.test.ts:350:  assert.equal((await login('user4@miamzy.test', 'motdepasse4')).status, 200);
test/api.test.ts:5:process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256';
```

Ce que l'historique contient, et pourquoi ce n'est plus un secret :

- `motdepasse${i}` dans `src/db.ts`, et `motdepasse1`, `motdepasse3`, `motdepasse4`, `motdepasse5` dans les tests et les preuves des étapes 2 et 6 : les mots de passe du jeu de données depuis le TP 1, dont celui de l'admin (`user20`). Ils sont **changés** : une base neuve prend son mot de passe dans `SEED_PASSWORD`, et l'ancien est refusé (voir plus bas).
- `test-secret-that-is-long-enough-for-hs256` : l'ancienne clé des tests, qui n'a jamais signé que des jetons d'une base en mémoire le temps de `npm test`. Les tests tirent maintenant une clé au hasard.
- `etude-de-cas/bloc-2-securite.md` (branche `etude-de-cas`) : notre réponse à une étude de cas de la partie 1, qui cite le code fautif de l'énoncé. Ce n'est pas un secret du projet.
- Les cinq jetons JWT des preuves des étapes 2 et 3 ont expiré 15 minutes après leur création ; la clé qui les a signés n'est ni dans le dépôt ni réutilisée.

Dans l'état actuel du code, la même recherche ne trouve plus rien :

```text
$ git grep --cached -n -I -E "$P" -- src test .env.example README.md openapi.yaml package.json; echo "code de sortie : $?"
code de sortie : 1
```

### La clé de signature et le mot de passe de la base ne sont nulle part dans le code

La clé n'est lue que dans l'environnement ([src/tokens.ts](../../src/tokens.ts)) ; SQLite n'a pas de mot de passe, la base est un fichier ignoré par Git ; le mot de passe des comptes du jeu de données est lu dans l'environnement ([src/db.ts](../../src/db.ts)) :

```ts
const secret = process.env.JWT_SECRET ?? "";
if (secret.length < 32)
  throw new Error("JWT_SECRET must be set and at least 32 characters long");
```

```ts
  const seedPassword = process.env.SEED_PASSWORD ?? "";
  if (seedPassword.length < 12)
    throw new Error(
      "SEED_PASSWORD must be set and at least 12 characters long to seed an empty database",
    );
```

### Le fichier de secrets est ignoré par Git, un fichier d'exemple sans valeurs est fourni

```text
$ cat .env.example
JWT_SECRET=
JWT_TTL_SECONDS=900
SEED_PASSWORD=

$ git check-ignore -v .env miamzy.db
.gitignore:9:.env	.env
.gitignore:4:*.db	miamzy.db

$ git ls-files | grep -E "\.env|\.db"
.env.example
```

### La clé de signature fait au moins 32 caractères aléatoires

Elle est générée, jamais inventée (`openssl rand -base64 48`, ou l'équivalent `node` donné dans le [README](../../README.md)). Longueur de la clé de mon `.env`, sans l'afficher :

```text
$ node -e "const v=require('fs').readFileSync('.env','utf8').match(/^JWT_SECRET=(.*)$/m)[1].trim(); console.log(v.length, 'caractères,', Buffer.from(v,'base64').length, 'octets aléatoires')"
64 caractères, 48 octets aléatoires
```

Avec une clé trop courte, le serveur refuse de démarrer :

```text
$ JWT_SECRET=court npm start

> miamzy-api@1.0.0 start
> node --env-file=.env src/server.ts

file:///C:/Projects/Web-service-TP-1/src/tokens.ts:5
  throw new Error("JWT_SECRET must be set and at least 32 characters long");
        ^

Error: JWT_SECRET must be set and at least 32 characters long

Node.js v22.24.0
code de sortie : 1
```

Sans `SEED_PASSWORD`, il refuse aussi de remplir une base vide :

```text
$ SEED_PASSWORD= DB_PATH=vide.db npm start

> miamzy-api@1.0.0 start
> node --env-file=.env src/server.ts

file:///C:/Projects/Web-service-TP-1/src/db.ts:77
    throw new Error(
          ^

Error: SEED_PASSWORD must be set and at least 12 characters long to seed an empty database

Node.js v22.24.0
code de sortie : 1
```

### L'ancien mot de passe admin ne fonctionne plus

Base neuve créée par `npm start` avec ce `.env`. L'ancien mot de passe de l'admin, visible dans l'historique, est refusé ; `$SEED_PASSWORD` (lu dans `.env`, jamais affiché) est accepté :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"user20@miamzy.test","password":"motdepasse20"}'
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:18:56 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 85

{"error":{"code":"INVALID_CREDENTIALS","message":"E-mail ou mot de passe incorrect"}}

$ curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3000/v1/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"user20@miamzy.test\",\"password\":\"$SEED_PASSWORD\"}"
200
```

### Rejoué par `npm test`

```text
ok 30 - secrets : sans clé de signature assez longue ni mot de passe du jeu de données, le serveur ne démarre pas
# tests 30
# pass 30
# fail 0
```

## Étape 10 — Un jeton partenaire en lecture seule

Jeton admin obtenu par `POST /v1/auth/login` avec `$SEED_PASSWORD` : `$T_ADMIN` (user20). Les jetons partenaires sont rangés dans `$T_PARTNER` et `$T_PARTNER2` ; ils valent 30 jours, ils sont donc remplacés par `<jeton masqué>` dans les réponses ci-dessous (`Content-Length` compte le jeton réel).

### L'admin émet un jeton limité à la lecture des commandes du restaurant 5

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/admin/partner-tokens -H "Authorization: Bearer $T_ADMIN" -H 'Content-Type: application/json' -d '{"partner":"StatResto","restaurantId":5}'
HTTP/1.1 201 Created
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:37:04 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 293

{"id":1,"partner":"StatResto","restaurantId":5,"accessToken":"<jeton masqué>","tokenType":"Bearer","expiresIn":2592000}
```

Ce que dit le jeton : à qui (`restaurant_id`), quoi (`role: partner`, lecture des commandes et rien d'autre), combien de temps (`exp` - `iat` = 30 jours), et quel jeton révoquer (`sub`). Aucune donnée personnelle :

```text
$ node -e "console.log(Buffer.from(process.argv[1].split('.')[1], 'base64url').toString())" "$T_PARTNER"
{"sub":"1","role":"partner","restaurant_id":5,"iat":1796992624,"exp":1799584624}
```

### Appel 1 — Lire les commandes de son restaurant : 200

Sans aucune donnée sur les clients qui ont commandé :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/restaurants/5/orders?limit=3' -H "Authorization: Bearer $T_PARTNER"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:37:05 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 283

{"data":[{"id":5,"status":"pending","totalCents":5709,"createdAt":"2026-11-06T19:38:51.075Z"},{"id":25,"status":"pending","totalCents":3891,"createdAt":"2026-11-06T22:58:51.075Z"},{"id":45,"status":"pending","totalCents":3806,"createdAt":"2026-11-07T02:18:51.075Z"}],"nextCursor":45}
```

### Appel 2 — Créer ou payer une commande : 403

Le plat 21 et la commande 5 appartiennent bien au restaurant 5 du jeton :

```text
$ node -e "$SQL" 'SELECT restaurant_id, status FROM orders WHERE id = 5'
5|pending
$ node -e "$SQL" 'SELECT id, restaurant_id FROM dishes WHERE id = 21'
21|5
```

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/restaurants/5/orders -H "Authorization: Bearer $T_PARTNER" -H 'Content-Type: application/json' -d '{"items":[{"dishId":21,"quantity":1}]}'
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:37:05 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"FORBIDDEN","message":"Votre rôle ne permet pas d'utiliser cette route"}}
```

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/orders/5/payments -H "Authorization: Bearer $T_PARTNER" -H 'Idempotency-Key: 7c0e4b1a-0000-4000-8000-000000000010'
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:37:05 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 91

{"error":{"code":"FORBIDDEN","message":"Votre rôle ne permet pas d'utiliser cette route"}}
```

### Appel 3 — Lire les commandes d'un autre restaurant : 403

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/restaurants/6/orders?limit=3' -H "Authorization: Bearer $T_PARTNER"
HTTP/1.1 403 Forbidden
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:37:06 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 102

{"error":{"code":"FORBIDDEN","message":"Ce jeton ne donne accès qu'aux commandes de son restaurant"}}
```

### Retirer l'accès à un partenaire sans toucher aux autres

Un second partenaire reçoit un jeton pour le restaurant 6 :

```http
$ curl -s -X POST http://127.0.0.1:3000/v1/admin/partner-tokens -H "Authorization: Bearer $T_ADMIN" -H 'Content-Type: application/json' -d '{"partner":"ChiffresPlus","restaurantId":6}'
{"id":2,"partner":"ChiffresPlus","restaurantId":6,"accessToken":"<jeton masqué>","tokenType":"Bearer","expiresIn":2592000}
```

L'admin révoque le premier jeton :

```http
$ curl -s -i -X DELETE http://127.0.0.1:3000/v1/admin/partner-tokens/1 -H "Authorization: Bearer $T_ADMIN"
HTTP/1.1 204 No Content
Date: Fri, 11 Dec 2026 12:37:06 GMT
Connection: keep-alive
Keep-Alive: timeout=5
```

Le premier partenaire est refusé dès l'appel suivant ; le second fonctionne toujours :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/restaurants/5/orders?limit=3' -H "Authorization: Bearer $T_PARTNER"
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer error="invalid_token"
Content-Length: 72
Date: Fri, 11 Dec 2026 12:37:06 GMT
Connection: keep-alive
Keep-Alive: timeout=5

{"error":{"code":"INVALID_TOKEN","message":"Jeton invalide ou expiré"}}

$ curl -s -o /dev/null -w '%{http_code}\n' 'http://127.0.0.1:3000/v1/restaurants/6/orders?limit=3' -H "Authorization: Bearer $T_PARTNER2"
200
```

```text
$ node -e "$SQL" 'SELECT id, partner, restaurant_id, revoked_at IS NOT NULL AS revoked FROM partner_tokens'
1|StatResto|5|1
2|ChiffresPlus|6|0
```

### Les mêmes cas, rejoués par `npm test`

```text
ok 31 - partenaire : l'admin émet un jeton limité à la lecture des commandes d'un restaurant
ok 32 - partenaire : 200 sur son restaurant sans donnée client, 403 sur un autre restaurant
ok 33 - partenaire : créer, payer, livrer ou lire autre chose = 403, rien de modifié
ok 34 - partenaire : révoquer un jeton coupe ce partenaire seulement, un jeton jamais émis est refusé
# tests 34
# pass 34
# fail 0
```

## Étape 11 — Les tests de sécurité

La règle de chaque test, l'attaque rejouée et le refus vérifié sont dans le tableau de l'étape 11 de [DECISIONS.md](../../DECISIONS.md). Comptes et jetons sont créés par le test lui-même : base en mémoire remplie par le code du serveur, clé de signature et mot de passe tirés au hasard.

### La sortie de `npm test` : 36 tests, TP 1 compris, en une seule commande

```text
$ npm test

> miamzy-api@1.0.0 test
> node --test test/*.test.ts

✔ double paiement : 3 envois avec la même clé = 1 seul paiement, 3 réponses identiques
✔ liste plafonnée : 100 000 demandés, jamais plus de 100, et page suivante
✔ profil sans fuite : ni e-mail, ni téléphone, ni mot de passe, même via une commande
✔ 404 sur une commande inexistante, au format d'erreur commun
✔ erreurs de création : JSON illisible = 400, panier vide = 422, même forme
✔ création : 201 + Location, et le code promo réduit le prix sans changer la commande normale
✔ rate limit : 429 avec Retry-After au-delà de 60/min sans bloquer un autre client
✔ transaction en échec : ROLLBACK, la base reste utilisable
✔ inscription : rôle forcé à client, mot de passe jamais renvoyé ni lisible en base
✔ connexion : bons identifiants = 200 et un jeton HS256 de 15 min au plus
✔ connexion : même 401 que le compte existe ou non
✔ sans jeton, jeton expiré ou illisible : 401 sur toutes les routes du TP 1
✔ jetons falsifiés : rôle modifié, sans signature, autre clé = 401, rien de modifié
✔ chacun ses commandes : deux clients, mêmes requêtes, chacun ne voit que les siennes
✔ paiement : la clé d'idempotence d'un autre client ne rejoue pas son paiement
✔ création : la commande appartient au client du jeton, même si le corps dit autre chose
✔ livreur et admin : le livreur ne voit que ses livraisons, l'admin voit tout
✔ refus par défaut : chaque route déclarée a une règle dans PERMISSIONS, et inversement
✔ route admin : admin 200 avec les commandes de tous, client et livreur 403, sans jeton 401
✔ statut : le livreur passe sa commande payée à « delivered », le client non
✔ rôles : un livreur ne crée ni ne paie de commande
✔ force brute : après 5 échecs, 429 + Retry-After, même avec le bon mot de passe, et rien du mot de passe dans les logs
✔ force brute : un e-mail inconnu se bloque pareil, et un succès remet le compteur à zéro
✔ profil : envoyer "role": "admin" ne change pas le rôle, seuls firstName et phone sont modifiables
✔ commande : quantité négative, nulle ou trop de lignes = 422, rien de créé
✔ commande : le prix, la remise et le statut envoyés par le client sont ignorés
✔ statut de commande inconnu = 422, la commande ne change pas
✔ recherche : ?q=piz renvoie les pizzerias, sans tenir compte de la casse
✔ recherche : une injection SQL ou un joker LIKE ne renvoie rien, la table est intacte
✔ secrets : sans clé de signature assez longue ni mot de passe du jeu de données, le serveur ne démarre pas
✔ partenaire : l'admin émet un jeton limité à la lecture des commandes d'un restaurant
✔ partenaire : 200 sur son restaurant sans donnée client, 403 sur un autre restaurant
✔ partenaire : créer, payer, livrer ou lire autre chose = 403, rien de modifié
✔ partenaire : révoquer un jeton coupe ce partenaire seulement, un jeton jamais émis est refusé
✔ jetons : bonne clé mais autre algorithme, ou jeton partenaire expiré = 401, rien de modifié
✔ injection SQL hors recherche : dans l'e-mail de connexion ou l'identifiant de l'URL, refusée, table users intacte
ℹ tests 36
ℹ pass 36
ℹ fail 0
```

Les 8 premiers sont ceux du TP 1 ; les 2 derniers sont les attaques ajoutées à cette étape (bonne clé mais autre algorithme, jeton partenaire expiré ; injection SQL dans l'e-mail de connexion et dans l'identifiant de l'URL).

## Étape 12 (bonus) — L'écran d'autorisation

Parcours fait avec l'API (`npm start`, port 3000) et l'application partenaire de démonstration (`npm run demo:partner`, port 4000), client `user1@miamzy.test`. Le jeton du client est rangé dans `$T_CLIENT`, celui d'un autre client (`user2`) dans `$T_OTHER`.

### Capture 1 — La page « StatResto souhaite lire vos commandes : Refuser / Autoriser »

![Page d'accord de Miamzy](etape12-1-accord.jpg)

Refuser renvoie chez StatResto sans rien lui donner :

```http
$ curl -s -i -X POST http://127.0.0.1:3000/v1/oauth/authorize -d 'client_id=statresto&redirect_uri=http%3A%2F%2Flocalhost%3A4000%2Fcallback&state=abc&decision=deny'
HTTP/1.1 302 Found
location: http://localhost:4000/callback?error=access_denied&state=abc
```

Une adresse de retour qui n'est pas celle enregistrée pour StatResto : 400, aucune redirection, donc aucun code ne part ailleurs :

```http
$ curl -s -i 'http://127.0.0.1:3000/v1/oauth/authorize?client_id=statresto&redirect_uri=https%3A%2F%2Fevil.test%2Fvol'
HTTP/1.1 400 Bad Request
Content-Type: application/json

{"error":{"code":"INVALID_CLIENT","message":"client_id inconnu ou redirect_uri différente de celle enregistrée"}}
```

### Capture 2 — Après « Autoriser », StatResto lit les commandes de ce client

![StatResto affiche les commandes du client](etape12-2-autorise.jpg)

« Autoriser » renvoie vers `http://localhost:4000/callback?code=…&state=…` ; StatResto échange ce code (`POST /v1/oauth/token`) contre un jeton `role: app` limité aux commandes de `user1`. Le client voit l'accord donné :

```http
$ curl -s -i http://127.0.0.1:3000/v1/authorizations -H "Authorization: Bearer $T_CLIENT"
HTTP/1.1 200 OK
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:56:08 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 93

{"data":[{"id":1,"app":"StatResto","createdAt":"2026-12-11T12:55:58.776Z","revokedAt":null}]}
```

### Capture 3 — Le client retire son accord : le jeton de StatResto est refusé

Un autre client ne peut pas retirer cet accord ; son propriétaire, oui :

```http
$ curl -s -i -X DELETE http://127.0.0.1:3000/v1/authorizations/1 -H "Authorization: Bearer $T_OTHER"
HTTP/1.1 404 Not Found
Content-Type: application/json
Date: Fri, 11 Dec 2026 12:56:08 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 90

{"error":{"code":"AUTHORIZATION_NOT_FOUND","message":"Aucun accord avec cet identifiant"}}

$ curl -s -i -X DELETE http://127.0.0.1:3000/v1/authorizations/1 -H "Authorization: Bearer $T_CLIENT"
HTTP/1.1 204 No Content
Date: Fri, 11 Dec 2026 12:56:08 GMT
Connection: keep-alive
Keep-Alive: timeout=5
```

« Relire » sur StatResto : Miamzy répond 401, la page du partenaire affiche « Miamzy refuse l'accès (401) : l'accord a été retiré ».

![StatResto refusé après le retrait de l'accord](etape12-3-revoque.jpg)

### Les mêmes cas, rejoués par `npm test`

```text
✔ écran d'autorisation : la page demande l'accord, refuse une application ou une adresse de retour inconnue
✔ écran d'autorisation : Refuser renvoie access_denied, un mauvais mot de passe ne donne aucun code
✔ écran d'autorisation : Autoriser donne un jeton qui lit les commandes de ce client, et rien d'autre
✔ écran d'autorisation : le client révoque son accord, le jeton est refusé, un autre client ne peut pas le révoquer
ℹ tests 40
ℹ pass 40
ℹ fail 0
```
