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

| Action | client | livreur | admin |
| --- | --- | --- | --- |
| S'inscrire, se connecter | ✓ | ✓ | ✓ |
| Créer une commande, la payer | les siennes | ✗ | ✗ |
| Lire une commande | les siennes | celles qu'il livre | toutes |
| Passer une commande à « livrée » | ✗ | celles qu'il livre | ✓ |
| Lire un profil | le sien | le sien | tous |
| Modifier son profil (prénom, téléphone) | le sien | le sien | le sien |
| Lister toutes les commandes | ✗ | ✗ | ✓ |

- **Décidé :** colonne `role` (`client`, `livreur`, `admin`). Mots de passe hachés avec scrypt et un sel par compte. L'inscription crée toujours un `client` et ne renvoie jamais le hachage. Admins et livreurs viennent uniquement du jeu de données.
- **Pourquoi :** SHA-256 est rapide, donc cassable en masse sur GPU ; scrypt est lent et gourmand en mémoire exprès. Si le rôle venait du client, n'importe qui s'inscrirait admin.
- **Écarté :** Argon2 (dépendance native), bcrypt (tronque à 72 octets), route de création d'admin (surface d'attaque pour un besoin rare). Limite acceptée : le 409 sur un e-mail déjà pris révèle qu'il a un compte.

## Étape 2 — Une connexion qui rend un jeton

- **Décidé :** `POST /v1/auth/login` rend un JWT HS256 contenant `sub`, `role`, `iat`, `exp`, valable 15 min au plus (`JWT_TTL_SECONDS`). Un middleware global renvoie 401 partout, sauf inscription et connexion. Même 401 que le compte existe ou non. Clé dans `.env`, ignoré par Git.
- **Pourquoi :** un JWT se lit librement, donc aucune donnée personnelle dedans. Une même API signe et vérifie : HS256 suffit. La liste blanche ferme par défaut les routes futures. Un scrypt factice sur un e-mail inconnu évite que le temps de réponse révèle les comptes.
- **Écarté :** RS256 (inutile sans vérificateur tiers), middleware `jwt` de Hono (casse notre format d'erreur), jeton de rafraîchissement (non demandé).

## Étape 3 — Un jeton qu'on ne peut pas modifier

- **Décidé :** le jeton n'est lu qu'à un endroit, par `verify(token, secret, "HS256")`, jamais par `decode`. Toute erreur donne 401 `INVALID_TOKEN`.
- **Pourquoi :** `verify` recalcule la signature, donc un rôle modifié ou une autre clé échouent. Imposer l'algorithme refuse `alg: none`.
- **Écarté :** lire l'algorithme dans l'en-tête du jeton (c'est l'attaquant qui l'écrit), messages d'erreur détaillés (ils renseignent l'attaquant).

## Étape 4 — Chacun ses commandes

- **Décidé :** l'identité vient uniquement du jeton (`c.get("user")`), jamais du corps ni de l'URL ; `userId` sort du corps de création de commande. Le filtre est dans la requête SQL (`WHERE o.id = ? AND o.user_id = ?`) : client = les siennes, livreur = `courier_id`, admin = tout. La commande, le profil ou le paiement d'un autre renvoie 404. Au paiement, l'appartenance est vérifiée avant la clé d'idempotence.
- **Pourquoi :** un identifiant envoyé par le client se falsifie, le jeton non. Filtrer en SQL rend impossible qu'une ligne d'un autre sorte, même dans une liste. 404 plutôt que 403 : les identifiants se suivent, un 403 confirmerait que la commande existe. Sans l'ordre appartenance → clé, rejouer la clé d'un autre renvoyait son paiement.
- **Écarté :** 403 (énumération des commandes), filtrer en code après la requête (un oubli suffit à fuiter), garder `userId` dans le corps en le comparant au jeton (un champ inutile à valider).

## Étape 5 — Des routes réservées

- **Décidé :** toutes les règles sont dans un seul tableau, `src/permissions.ts` (« méthode + route → rôles »), appliqué par le middleware global. Une route sans règle est refusée (403), et un test échoue si une route déclarée n'a pas de règle. `GET /v1/admin/orders` est réservée à l'admin ; `PATCH /v1/orders/:id` (`paid` → `delivered`) au livreur sur ses commandes et à l'admin ; créer et payer, aux clients.
- **Pourquoi :** un contrôle posé route par route finit par être oublié sur la prochaine route ; un tableau central fermé par défaut, vérifié par un test, ne peut pas l'être. Ici 403 plutôt que 404 : la route est publique dans le contrat, le refus ne révèle aucune donnée. Le passage à `delivered` vérifie le statut dans la même requête SQL que l'écriture, donc deux appels simultanés ne livrent pas deux fois.
- **Écarté :** un `requireRole()` à poser sur chaque route (oubliable), une liste des routes interdites (ouverte par défaut), filtrer `GET /v1/orders` par rôle comme seule route admin (un client recevrait 200, pas 403).

## Étape 6 — Une connexion qu'on ne peut pas forcer

- **Décidé :** en plus de la limite par IP du TP 1, les échecs sont comptés par e-mail : au 5e échec, le compte est bloqué 15 minutes (429 + `Retry-After`), même avec le bon mot de passe. Une connexion réussie remet le compteur à zéro. Les e-mails inconnus sont comptés et bloqués pareil. Chaque échec est journalisé (`login_failed` : e-mail, IP, numéro d'essai), jamais le mot de passe.
- **Pourquoi :** la limite du TP 1 laisse 60 essais par minute et par IP, soit environ 86 000 par jour, et rien n'arrête un attaquant qui change d'IP ; compter par compte l'arrête quelle que soit l'adresse. Bloquer aussi les e-mails inconnus évite de révéler qu'ils n'ont pas de compte. L'e-mail reste dans les journaux pour pouvoir enquêter.
- **Écarté :** compter seulement par IP (contourné en changeant d'adresse), un blocage définitif (un attaquant pourrait verrouiller n'importe quel compte), Redis pour un seul serveur. Limites connues : un attaquant peut bloquer un compte 15 minutes ; le compteur est en mémoire, propre à chaque serveur.

## Étape 7 — Des champs et des valeurs vérifiés

| Route d'écriture | Champs lus | Valeurs permises | Calculé par le serveur, jamais reçu |
| --- | --- | --- | --- |
| `POST /v1/auth/register` | `firstName`, `email`, `phone`, `password` | prénom de 1 à 50 caractères, e-mail valide (254 max), téléphone de 6 à 20 chiffres, espaces ou `+`, mot de passe de 12 à 128 caractères | `id`, `role` (toujours `client`), hachage du mot de passe, `createdAt` |
| `POST /v1/auth/login` | `email`, `password` | chaînes de 254 et 128 caractères au plus | le jeton (`sub`, `role`, `exp`) |
| `PATCH /v1/users/:id` (nouvelle) | `firstName`, `phone`, chacun optionnel | les mêmes règles qu'à l'inscription | `role`, `email`, mot de passe, `id`, `createdAt` : non modifiables ici |
| `POST /v1/restaurants/:id/orders` | `items[].dishId`, `items[].quantity`, `promoCode` | 1 à 20 lignes ; un plat de ce restaurant ; quantité entière de 1 à 50 ; un code promo connu | propriétaire (le jeton), prix unitaires (la base), `discountCents`, `totalCents`, `status` = `pending`, `createdAt` |
| `POST /v1/orders/:id/payments` | aucun corps, seulement l'en-tête `Idempotency-Key` | une clé non vide | `amountCents` (le total de la commande), `status`, `createdAt` |
| `PATCH /v1/orders/:id` | `status` | `pending`, `paid` ou `delivered` (422 sinon) ; seul `paid` → `delivered` est accepté (409 sinon) | tout le reste de la commande |

- **Décidé :** chaque parseur de `src/validation.ts` ne lit que les champs de sa ligne et rend un objet neuf ; un autre champ (`role`, `totalCents`, `status` à la création…) est ignoré, pas rejeté. Un champ attendu mais de mauvais type ou hors bornes donne 422 avec un code par champ. Nouvelle route `PATCH /v1/users/:id` : seulement son propre profil, sinon 404 (même pour l'admin), écrite par une requête SQL fixe (`first_name = COALESCE(?, first_name)`), jamais construite à partir des clés reçues. Le panier est limité à 20 lignes. Le contrat est aligné : `delivered` dans les statuts, `INVALID_USER` retiré, `TOO_MANY_ITEMS` ajouté.
- **Pourquoi :** une liste blanche par route est fermée par défaut : une colonne ajoutée demain (`role`, `courier_id`) ne devient pas modifiable par accident, alors qu'une liste noire oublie toujours la suivante. Ignorer plutôt que rejeter : les applis du TP 1 envoient encore `userId`, les refuser les casserait sans rien protéger, puisque le champ n'est jamais lu. Prix, remise, statut et propriétaire viennent du serveur : les recevoir, c'est laisser le client fixer son prix ou s'attribuer une commande. Les règles du prénom et du téléphone sont écrites une seule fois, partagées avec l'inscription. Chaque ligne du panier coûte une requête en base : sans plafond, un panier de 100 000 lignes en coûterait autant.
- **Écarté :** rejeter en 422 tout champ inconnu (casse les clients existants) ; un `UPDATE` construit à partir des clés du corps (c'est l'assignation de masse elle-même) ; changer l'e-mail par cette route (c'est l'identifiant de connexion et la clé du blocage de l'étape 6, il faudrait le reconfirmer) ou le mot de passe (il faudrait l'ancien) ; laisser l'admin modifier le profil des autres (aucun besoin, surface en plus) ; `PATCH /v1/users/me` (même effet, mais deux adresses pour une même ressource) ; une bibliothèque de validation comme Zod (une dépendance pour six routes).
