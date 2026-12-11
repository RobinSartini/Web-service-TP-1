# Journal de décisions — Robin Sartini

Langage et framework choisis : TypeScript (exécuté directement par Node.js 22, sans build) avec Hono
Base de données choisie : SQLite, via le module `node:sqlite` intégré à Node

| Étape | Ce qu'on a décidé | Pourquoi | Ce qu'on a écarté |
| ------- | ------------------- | ---------- | ------------------- |
| 0 | TypeScript + Hono + SQLite dans un seul processus. Node exécute le TypeScript directement, `tsc` sert seulement à vérifier les types. Contrat OpenAPI (`openapi.yaml`) écrit avant le code. Prix en centimes entiers, dates ISO 8601 UTC. | Le typage attrape une faute de nom de champ (cas 8) avant l'exécution, sans ajouter d'étape de build. Pour 5 routes, Hono est léger, et `app.request()` permet de tester sans lancer de serveur. SQLite est un simple fichier, il n'y a rien à installer. Les centimes entiers évitent les erreurs d'arrondi des flottants sur l'argent, et l'ISO 8601 se lit partout sans ambiguïté de fuseau. | Express, Postgres, Docker, microservices : trop lourds pour cette taille. Prix en euros décimaux, timestamps Unix. |
| 1 | Ressources `/v1/orders`, `/v1/orders/{id}`, `/v1/restaurants/{id}/orders`, `/v1/orders/{id}/payments`, `/v1/users/{id}`. La version est dans l'URL. Au premier lancement, la base se remplit automatiquement en une seule transaction : 20 utilisateurs, 20 restaurants × 5 plats, 5 000 commandes. Le prix d'une commande est calculé par le serveur. | Les URL se devinent : noms au pluriel, aucun verbe, c'est la méthode HTTP qui dit l'action. La version dans l'URL se voit dans chaque log et chaque capture. La transaction rend le remplissage quasi instantané. Si le client envoyait le prix, il pourrait commander une pizza à 1 centime. | Version dans un en-tête (invisible et facile à oublier). Un fichier SQL de 5 000 lignes. Un prix envoyé par le client. |
| 2 | Un format unique `{ error: { code, message } }`, produit par une seule fonction `fail()`. JSON illisible : 400. Ressource de l'URL introuvable : 404. JSON lisible mais contenu invalide (panier vide, plat d'un autre restaurant…) : 422. Les routes inconnues renvoient la même forme. | Avec une seule forme, le front écrit un seul gestionnaire d'erreur. Le `code` est stable pour le programme, le `message` est fait pour l'humain. Le code de statut dit au client quoi corriger : son URL, sa syntaxe ou ses données. | Codes opaques (« E42 »), réponses 200 avec `ok: false`, tout en 400. |
| 3 | Pagination par curseur : 20 éléments par défaut, plafonnés à 100 (on plafonne au lieu de refuser). Requête envoyée à la base : `SELECT id, status, restaurant_id, user_id, total_cents, created_at FROM orders WHERE id > ? ORDER BY id LIMIT ?` (avec `limit=100000`, on obtient `LIMIT 100`). | Le curseur reste rapide même à la page 10 000 : la base saute directement à la bonne ligne grâce à l'index de la clé primaire. Il ne saute ni ne duplique de commande si une nouvelle arrive pendant la lecture. En plafonnant, le client reçoit quand même une réponse utile. | Numéro de page avec `OFFSET`, qui relit toutes les lignes précédentes. Tout lire puis découper dans le code. |
| 4 | La clé d'idempotence est fabriquée par le client (un UUID) et envoyée dans l'en-tête `Idempotency-Key`. Elle est rangée dans la table `payments` (colonne `UNIQUE`) et gardée aussi longtemps que le paiement. Au deuxième envoi, l'API renvoie la même réponse (201, même corps). Sans clé : 400. En plus, `order_id` est `UNIQUE` et une commande déjà payée avec une autre clé renvoie 409. | Seul le client sait que deux envois sont le même essai. Garder la clé avec le paiement, c'est une seule écriture et aucune clé orpheline. Une appli qui réessaie après une coupure veut le résultat, pas une erreur qu'elle prendrait pour un échec. Sans clé, on ne peut pas garantir l'unicité. | Clé générée par le serveur (le client ne la connaît pas au moment du réessai). Répondre 409 au rejeu. Redis avec expiration. |
| 5 | La table `users` contient `id, first_name, email, phone, password_hash, created_at`. Seuls `id, firstName, createdAt` sortent. Les colonnes sont toujours listées explicitement (jamais de `SELECT *`), et la réponse est construite à la main. La commande n'embarque que `{ id, firstName }` de l'utilisateur. | L'e-mail et le téléphone sont des données personnelles. Le hash du mot de passe permet une attaque hors ligne. Une colonne ajoutée demain n'apparaît dans aucun `SELECT`, elle ne peut donc pas sortir par accident. | Retirer les champs sensibles après coup (une liste noire : on oubliera le prochain). |
| 6 | Compteur par adresse IP, fenêtre fixe de 60 s, 60 requêtes par minute. C'est le premier middleware, donc il passe avant toute requête SQL. Au-delà : 429 avec `Retry-After`. **Avec 3 serveurs**, le compteur en mémoire (`Map`) serait propre à chaque serveur, et un client pourrait faire jusqu'à 3 × 60 requêtes. Il faudrait alors un compteur partagé dans Redis (`INCR` + `EXPIRE`). | Sans authentification, l'IP est le seul identifiant que le client ne peut pas falsifier. Une appli normale fait au plus environ une requête par seconde. Placé en premier, le contrôle fait qu'une requête refusée ne coûte rien à la base. Limite connue : 800 étudiants derrière une même IP se partagent les 60 requêtes, on comptera par utilisateur au bloc 2. | Compter avec un en-tête envoyé par le client (il suffit d'en changer à chaque requête). Mettre Redis dès maintenant pour un seul serveur. |
| 7 | Champ optionnel `promoCode` à la création de commande. Ajout de `discountCents` et `promoCode` dans la réponse, `totalCents` reste le prix à payer. Pas de v2. Les codes sont dans une constante (`BIENVENUE10` = 10 %), et un code inconnu renvoie 422. | Il n'y a que des ajouts optionnels : les 40 000 applis installées n'envoient pas ce champ et ignorent les nouveaux, donc rien ne casse. Une v2 ne sert que pour un changement cassant. | Renommer `totalCents` (cassant). Créer une v2. Une table `promo_codes` (utile seulement quand le métier voudra créer des codes sans redéployer). |
| 8 | 7 tests avec `node:test` (intégré à Node), lancés par `npm test` : double paiement, liste plafonnée et page suivante, profil sans fuite (y compris dans la commande), 404, JSON illisible et panier vide avec la même forme d'erreur, création en 201 avec code promo, rate limit. | Ce sont les protections qu'on peut casser sans s'en rendre compte. Chaque test vérifie le contenu, pas seulement le statut : nombre de paiements en base, clés exactes de l'objet, total calculé. | Jest ou Vitest, qui ajouteraient une dépendance sans rien apporter de plus. |

# Journal de décisions, bloc 2 — Groupe : Robin Sartini, Nathan Martel, Axel Augis

## Étape 1 — Comptes et rôles

Tableau des rôles et des droits :

| Action | client | livreur | admin |
| --- | --- | --- | --- |
| S'inscrire, se connecter | ✓ | ✓ | ✓ |
| Créer une commande, la payer | les siennes | ✗ | ✗ |
| Lire une commande | les siennes | celles qu'il livre | toutes |
| Passer une commande à « livrée » | ✗ | celles qu'il livre | ✓ |
| Lire un profil | le sien | le sien | tous |
| Lister toutes les commandes | ✗ | ✗ | ✓ |

- **Ce qu'on a décidé :**
  - Une colonne `role` dans `users`, avec `CHECK (role IN ('client', 'livreur', 'admin'))` et la valeur par défaut `client`.
  - Mots de passe hachés avec **scrypt** (`node:crypto`) et un sel aléatoire de 16 octets par compte, stockés sous la forme `sel:hash`.
  - La route `POST /v1/auth/register` ne lit que `firstName`, `email`, `phone` et `password`. Elle crée toujours un `client` et renvoie `{ id, firstName, email, role, createdAt }`, sans le hachage.
  - Mot de passe de 12 à 128 caractères. Un e-mail déjà pris renvoie 409.
  - Les admins et les livreurs ne sont créés que par le jeu de données : 18 clients, 1 livreur (id 19), 1 admin (id 20).
- **Pourquoi :**
  - scrypt est lent et consomme beaucoup de mémoire exprès, ce qui rend chaque essai coûteux.
  - Le sel empêche les tables précalculées et fait qu'un même mot de passe donne deux hachages différents.
  - La limite de 128 caractères empêche d'envoyer un mot de passe énorme pour faire tourner scrypt longtemps.
  - Si l'inscription acceptait un `role`, n'importe qui pourrait s'inscrire admin. Le rôle ne vient donc jamais du client, et `INSERT … ON CONFLICT(email) DO NOTHING` évite qu'une course entre deux inscriptions produise un doublon.
- **Ce qu'on a écarté, et pourquoi :**
  - Argon2 : un peu meilleur, mais c'est une dépendance native à compiler.
  - bcrypt : tronque les mots de passe au-delà de 72 octets.
  - SHA-256, avec ou sans sel : trop rapide.
  - Une route de création d'admin, même réservée aux admins : c'est une surface d'attaque en plus.

## Étape 2 — Une connexion qui rend un jeton

- **Ce qu'on a décidé :**
  - `POST /v1/auth/login` renvoie `{ accessToken, tokenType: "Bearer", expiresIn }`.
  - Le jeton contient seulement `sub` (id du compte), `role`, `iat` et `exp`.
  - Signature HS256 avec `hono/jwt`. La vérification impose l'algorithme : `verify(token, secret, "HS256")`.
  - Durée de vie : `JWT_TTL_SECONDS`, 900 s par défaut, plafonnée à 900 s même si la variable demande plus. À l'expiration : 401, on se reconnecte.
  - Un seul middleware global, placé avant toutes les routes, refuse tout sans jeton valide (401), sauf la liste blanche `/v1/auth/register` et `/v1/auth/login`.
  - Mauvais identifiants : toujours 401 `INVALID_CREDENTIALS`, même message que l'e-mail existe ou non.
  - La clé de signature vient de `.env` (ignoré par Git), avec un `.env.example` sans valeur. L'API refuse de démarrer si la clé fait moins de 32 caractères.
- **Pourquoi :**
  - Un JWT est encodé, pas chiffré : n'importe qui lit son contenu. On n'y met donc ni e-mail, ni téléphone, ni hachage.
  - Le rôle est dans le jeton pour éviter une requête en base à chaque appel. Contrepartie acceptée : un changement de rôle ne s'applique qu'au jeton suivant, donc au plus 15 minutes après.
  - HS256 suffit, parce que c'est la même API qui signe et qui vérifie. Imposer l'algorithme fait refuser les jetons `alg: none` ou qui changent d'algorithme (prépare l'étape 3).
  - Une liste blanche ferme par défaut : une route ajoutée demain est protégée sans qu'on y pense.
  - Quand l'e-mail est inconnu, on calcule quand même un scrypt sur un hachage factice. Sinon, la réponse arriverait plus vite et révélerait que le compte n'existe pas. La comparaison utilise `timingSafeEqual`.
  - La clé est hors du code dès maintenant : si elle entrait dans l'historique Git, il faudrait la changer à l'étape 9.
- **Ce qu'on a écarté, et pourquoi :**
  - RS256 : une paire de clés ne sert que si un tiers doit vérifier nos jetons.
  - Le middleware `jwt` de Hono : il renvoie ses erreurs dans son propre format, ce qui casserait le format d'erreur unique du TP 1.
  - Un jeton de rafraîchissement : pas demandé, et c'est un second jeton à protéger.
  - Une session côté serveur : il faudrait la stocker et la partager entre serveurs.
  - Une liste noire de routes protégées : la prochaine route oubliée serait ouverte.
