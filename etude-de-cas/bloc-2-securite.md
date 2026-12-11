# Études de cas, bloc 2 : sécurité — Groupe : ..............

## Cas 1 : Le bulletin de Léa

**Question 1 : Que reçoit Léa avec `/v1/bulletins/2088` ?**

Un `200 OK` avec le bulletin d'un autre élève : ses notes, ses appréciations, ses absences.

**Question 2 : Qu'est-ce que la route vérifie, et qu'est-ce qu'elle ne vérifie pas ?**

Elle vérifie l'**authentification** : le jeton est valide, donc quelqu'un de l'école est connecté. Elle ne vérifie pas l'**autorisation** : que ce bulletin appartient à la personne connectée. Être connecté et avoir le droit, ce sont deux questions différentes. C'est une faille d'autorisation au niveau de l'objet (IDOR, ou BOLA dans le Top 10 API de l'OWASP).

**Question 3 : Combien de temps pour récupérer toute l'école ?**

Les identifiants se suivent, il suffit d'une boucle de 1 à 5 000. Sans limite de débit, à 50 requêtes par seconde, ça prend moins de deux minutes. Un script de trois lignes suffit, pas besoin d'être expert.

**Question 4 : La correction, et quel code renvoyer ?**

L'identité de l'élève vient du jeton vérifié (`req.user.id`), jamais de l'URL. On cherche le bulletin **et** son propriétaire en une seule requête :

```js
app.get('/v1/bulletins/:id', verifierJeton, async (req, res) => {
  const bulletin = await db.bulletins.findOne({ id: req.params.id, eleveId: req.user.id });
  if (!bulletin) return res.status(404).json({ error: { code: 'BULLETIN_NOT_FOUND', message: 'Bulletin introuvable' } });
  res.json(bulletin);
});
```

On renvoie **404**, pas 403. Un 403 dit « ce bulletin existe, mais il n'est pas à toi » : l'attaquant apprend quels identifiants existent. Avec un 404, un bulletin qui n'est pas le sien et un bulletin qui n'existe pas sont indiscernables. (Pour les parents et les professeurs, il faut une règle par rôle : parent de cet élève, professeur de cette classe.)

## Cas 2 : Deux réponses, une nuit agitée

**Question 1 : Que s'est-il passé cette nuit ?**

Une **attaque par force brute** (ou *credential stuffing* si l'attaquant essaie des couples e-mail / mot de passe issus de fuites d'autres sites). 40 000 essais en 3 heures depuis une seule adresse, environ 4 par seconde, et rien ne l'a arrêté.

**Question 2 : Les deux problèmes ?**

1. Aucune **limite de débit** (rate limiting) sur la connexion : on peut essayer autant de mots de passe qu'on veut.
2. Les **messages et les codes d'erreur diffèrent** selon que le compte existe (`401`, « Mot de passe incorrect pour ce compte ») ou non (`404`, « Aucun compte avec cet e-mail »).

**Question 3 : Qu'apprend l'attaquant en comparant les deux réponses ?**

Si un e-mail a un compte. C'est l'**énumération de comptes** : il trie sa liste, garde les e-mails clients et concentre ses essais dessus. Il peut aussi envoyer un hameçonnage crédible (« Votre commande sur la boutique… »). Et savoir qu'une personne est cliente d'un site est déjà une donnée personnelle.

**Question 4 : Trois protections, et la réponse une fois protégée.**

1. **Limiter les tentatives** par adresse IP et par compte (par exemple 5 échecs en 15 minutes), avec un délai qui augmente, puis `429` et `Retry-After`.
2. **Une seule réponse** pour « compte inconnu » et « mauvais mot de passe » : même code, même message, même temps de réponse (on hache quand même un mot de passe factice si le compte n'existe pas, pour que le chronomètre ne trahisse rien).
3. **Rendre chaque essai coûteux** : hachage lent (bcrypt ou Argon2), double authentification, alerte envoyée à l'utilisateur après plusieurs échecs.

Réponse à un mauvais identifiant, compte existant ou non :

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{ "error": { "code": "INVALID_CREDENTIALS", "message": "E-mail ou mot de passe incorrect" } }
```

Réponse une fois la limite atteinte :

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 900
Content-Type: application/json

{ "error": { "code": "TOO_MANY_ATTEMPTS", "message": "Trop de tentatives. Réessayez dans 15 minutes." } }
```

## Cas 3 : Qui es-tu ? Je te crois sur parole

**Question 1 : Que fait la fonction avec le jeton, et que ne fait-elle pas ?**

Elle coupe le JWT, décode la partie du milieu (le contenu, en base64) et croit ce qui est écrit. Elle **lit** le jeton, elle ne le **vérifie** pas : la troisième partie, la signature, est ignorée. Elle ne vérifie pas non plus l'algorithme, l'expiration ni l'émetteur. En plus, sans en-tête `Authorization`, elle plante (500 au lieu de 401).

**Question 2 : Comment un membre devient coach ?**

1. Il se connecte normalement et récupère son jeton.
2. Il copie la partie du milieu et la décode (jwt.io ou `atob` dans la console) : `{ "sub": 318, "role": "membre" }`.
3. Il remplace `"membre"` par `"coach"` (ou `"sub": 318` par l'identifiant de quelqu'un d'autre pour usurper son compte).
4. Il ré-encode en base64 et recolle les trois parties, avec l'ancienne signature ou n'importe quoi à la place.
5. Il envoie ce jeton : le serveur le croit. Aucun secret n'a été nécessaire.

**Question 3 : Quelle information manque dans le jeton ?**

L'**expiration** (`exp`). Les jetons ne sont jamais renouvelés, donc un jeton volé (téléphone perdu, Wi-Fi public, journal mal protégé) reste valable **pour toujours**. Le seul moyen de l'annuler est de changer la clé de signature, ce qui déconnecte tous les membres.

**Question 4 : Que doit faire la fonction à la place ?**

Dans l'ordre, et chaque échec renvoie `401` :

1. Vérifier que l'en-tête existe et a la forme `Bearer <jeton>`.
2. **Vérifier la signature** avec la clé du serveur, en imposant l'algorithme (`HS256` par exemple, refuser `none`).
3. Vérifier `exp` (expiré ?), puis l'émetteur (`iss`) et le destinataire (`aud`).
4. Seulement ensuite, lire `sub`. Le rôle est relu en base plutôt que dans le jeton, pour qu'un coach rétrogradé ou un compte supprimé perde ses droits tout de suite.

```js
const contenu = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'salle-api' });
```

Les jetons doivent durer peu (15 minutes), avec un jeton de rafraîchissement révocable.

## Cas 4 : Le partenaire nutrition

**Question 1 : À combien d'adhérents NutriApp a-t-elle accès ?**

Aux **12 000**. La clé ne vise personne en particulier et les identifiants se suivent : il suffit de boucler sur `/v1/members/{id}`. Elle devrait avoir accès aux **300** qui utilisent NutriApp, et seulement aux données utiles à la nutrition (le poids, sans doute pas les blessures).

**Question 2 : Qui a donné son accord ? Problème RGPD ?**

Personne : la salle a décidé seule. C'est un problème grave au regard du RGPD. Ce sont des **données de santé**, une catégorie particulière (article 9) qui demande le **consentement explicite** de la personne. Les 11 700 adhérents qui n'utilisent pas NutriApp n'ont rien demandé, et même les 300 autres n'ont pas consenti à partager leurs blessures. Le principe de minimisation (ne transmettre que le nécessaire) n'est pas respecté non plus.

**Question 3 : La clé fuit. Que faire, et pour les 300 utilisateurs ?**

1. **Révoquer la clé** immédiatement.
2. Lire les journaux pour savoir ce qui a été lu avec cette clé, et depuis quand.
3. Considérer que les données de santé des 12 000 adhérents ont fuité : **notifier la CNIL sous 72 heures** et prévenir les adhérents (le risque est élevé).

Pour les 300 utilisateurs : comme il n'y a qu'une seule clé pour tout le monde, la révoquer coupe NutriApp pour tous, jusqu'à ce qu'une nouvelle clé soit émise et installée. On ne peut pas couper « juste ce qui a fuité ».

**Question 4 : Le fonctionnement qu'il aurait fallu.**

Une délégation **OAuth 2** (flux *authorization code*) :

1. Dans NutriApp, l'adhérent clique sur « Connecter ma salle de sport ».
2. Il est redirigé vers la page de connexion **de la salle** (NutriApp ne voit jamais son mot de passe).
3. La salle affiche : « NutriApp souhaite lire votre poids et votre fréquence cardiaque ». Il clique sur « Autoriser ».
4. Il revient sur NutriApp avec un code, que NutriApp échange côté serveur contre un **jeton d'accès**.

Ce jeton est limité de trois façons : **à qui** (cet adhérent seulement, l'API répond sur `/v1/me/health-data`), **à quoi** (le scope `health:read`, sans les blessures), **pour combien de temps** (une heure, plus un jeton de rafraîchissement). L'adhérent peut retirer l'accès depuis son compte. En cas de fuite, on révoque les jetons de NutriApp, et les 300 utilisateurs n'ont qu'à cliquer de nouveau sur « Autoriser ».

## Cas 5 : Le bouton invisible

**Question 1 : Un vendeur peut-il obtenir l'export ?**

Oui. La route ne vérifie que le jeton, et un vendeur en a un. Il trouve l'adresse dans le code JavaScript du front, que tous les utilisateurs téléchargent : une recherche de « admin » dans les sources des outils de développement suffit. Il peut aussi passer `isAdmin` à `true` dans la console pour faire apparaître le bouton. Ensuite, un `curl` avec son jeton renvoie tout le fichier clients.

**Question 2 : Où est la règle de sécurité aujourd'hui, où devrait-elle être ?**

Aujourd'hui, dans le front : elle ne fait que masquer un bouton, c'est du confort d'affichage. Elle doit être **sur le serveur**, dans la route, car c'est le seul code que l'utilisateur ne contrôle pas. Le front ne fait que refléter la règle. Idéalement, tout ce qui est sous `/v1/admin` est refusé par défaut : une route à laquelle on a oublié de mettre une règle est alors fermée, pas ouverte.

**Question 3 : La différence avec le cas 1 ?**

- **Cas 1 : autorisation sur l'objet** (BOLA). Léa a le droit d'utiliser la fonction « voir un bulletin », mais pas sur **ce** bulletin. C'est horizontal : un élève accède aux données d'un autre élève.
- **Cas 5 : autorisation sur la fonction** (BFLA). Le vendeur n'a le droit d'utiliser **cette fonction** sur aucune donnée. C'est vertical : un rôle inférieur utilise une fonction réservée à un rôle supérieur.

**Question 4 : La correction, et la réponse reçue par le vendeur.**

```js
function exigerRole(role) {
  return (req, res, next) => req.user.role === role
    ? next()
    : res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Fonction réservée aux administrateurs' } });
}

// Toutes les routes admin passent par la même porte : une route oubliée reste protégée.
app.use('/v1/admin', verifierJeton, exigerRole('admin'));

app.get('/v1/admin/export-clients', async (req, res) => {
  res.json(await db.clients.findAll());
});
```

```http
HTTP/1.1 403 Forbidden
Content-Type: application/json

{ "error": { "code": "FORBIDDEN", "message": "Fonction réservée aux administrateurs" } }
```

Ici on renvoie 403 et non 404 : l'existence de la route n'est pas un secret (elle est dans le front), et le vendeur est bien identifié, il n'a juste pas le droit.

## Cas 6 : Le tarif qui n'existe pas

**Question 1 : Les trois anomalies de la requête d'hier.**

1. `"tarif": "agent"` : ce tarif n'existe pas dans la liste.
2. `"prix": 0` : le prix est fixé par le client.
3. `"valide": true` : le client marque lui-même son billet comme valide, sans avoir payé.

Le `...req.body` recopie tout ce que le client envoie dans la base. C'est l'**assignation de masse** (*mass assignment*).

**Question 2 : Pourquoi la liste déroulante n'a rien empêché ?**

Parce qu'elle n'existe que dans l'appli. L'attaquant n'utilise pas le formulaire : il envoie sa requête directement avec `curl`, les outils de développement ou un proxy. Tout contrôle fait côté client est du confort, pas de la sécurité.

**Question 3 : Quels champs le client peut envoyer, lesquels sont calculés par le serveur ?**

- **Envoyés par le client** : `trajet` et `tarif` (parmi `plein`, `jeune`, `senior`).
- **Calculés par le serveur** : `prix` (à partir du trajet et du tarif), `valide` (passe à `true` après le paiement), `userId` (du jeton), l'identifiant et la date. Le serveur vérifie aussi que le voyageur a droit au tarif jeune ou senior (âge du profil).

**Question 4 : La correction, et la réponse pour un tarif inconnu.**

Deux listes côté serveur : celle des champs acceptés, celle des valeurs acceptées.

```js
const TARIFS = { plein: 1, jeune: 0.75, senior: 0.6 };

app.post('/v1/billets', verifierJeton, async (req, res) => {
  const { trajet: trajetId, tarif } = req.body; // seuls ces deux champs sont lus, prix et valide sont ignorés
  if (!Object.hasOwn(TARIFS, tarif)) {
    return res.status(422).json({ error: { code: 'UNKNOWN_FARE', message: 'Tarif inconnu. Valeurs acceptées : plein, jeune, senior.' } });
  }
  const trajet = await db.trajets.findById(trajetId);
  if (!trajet) return res.status(422).json({ error: { code: 'UNKNOWN_TRIP', message: 'Trajet inconnu' } });

  const billet = await db.billets.insert({
    trajetId: trajet.id,
    tarif,
    userId: req.user.id,
    prixCents: Math.round(trajet.prixPleinCents * TARIFS[tarif]),
    valide: false, // passe à true quand le paiement est confirmé
  });
  res.status(201).json(billet);
});
```

```http
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json

{ "error": { "code": "UNKNOWN_FARE", "message": "Tarif inconnu. Valeurs acceptées : plein, jeune, senior." } }
```

422 car le JSON est lisible, mais sa valeur est refusée (la même règle que dans notre API Miamzy).

## Cas 7 : La recherche

**Question 1 : La requête quand `q` vaut `harry`.**

```sql
SELECT * FROM livres WHERE titre LIKE '%harry%'
```

**Question 2 : La requête quand `q` vaut `%' OR '1'='1`.**

```sql
SELECT * FROM livres WHERE titre LIKE '%%' OR '1'='1%'
```

L'apostrophe tapée par l'utilisateur a fermé la chaîne : son texte est devenu du **SQL**. `LIKE '%%'` est vrai pour tous les titres, la base renvoie donc **tout le catalogue**. Ce n'est pas grave en soi, mais ça prouve que l'injection SQL fonctionne.

**Question 3 : La table `adherents` est-elle en danger ?**

Oui. Avec un `UNION`, l'attaquant colle le résultat d'une autre requête à la suite :

```sql
-- q = zzz' UNION SELECT id, nom, email, mot_de_passe FROM adherents --
SELECT * FROM livres WHERE titre LIKE '%zzz' UNION SELECT id, nom, email, mot_de_passe FROM adherents -- %'
```

Il trouve le nombre de colonnes en quelques essais, et le nom des tables dans le schéma de la base. La route est publique : n'importe qui sur Internet peut le faire, sans compte. Selon les droits du compte de base de données, il peut aussi modifier ou supprimer des données.

**Question 4 : La correction. Un ORM protège-t-il d'office ?**

Une **requête paramétrée** : la requête d'un côté, les données de l'autre. La base reçoit `q` comme une valeur, jamais comme du SQL.

```js
app.get('/v1/livres', async (req, res) => {
  const q = String(req.query.q ?? '').slice(0, 100);
  const sql = 'SELECT id, titre, auteur FROM livres WHERE titre LIKE ? LIMIT 50';
  res.json(await db.query(sql, ['%' + q + '%']));
});
```

Un ORM protège **si on utilise ses méthodes** (`where: { titre: { contains: q } }`), qui paramètrent toutes seules. Il ne protège pas d'office : ses fonctions de requête brute (`sequelize.query`, `knex.raw`, `$queryRawUnsafe` chez Prisma) restent vulnérables dès qu'on y concatène du texte. En plus, le compte de base utilisé par cette route devrait être en lecture seule sur `livres`.

## Cas 8 : « C'est bon, je l'ai retirée »

**Question 1 : La clé est-elle encore accessible ?**

Oui. Git garde tout l'historique : `git show 7be0d13:config.js` ou `git log -p` l'affiche, pour n'importe qui qui clone le dépôt, et GitHub montre le commit dans le navigateur. Des robots scannent les dépôts publics en continu à la recherche de clés : il faut considérer qu'elle a été récupérée dans les minutes qui ont suivi le push. Les forks et les clones existants la gardent aussi, même si on réécrit l'historique.

**Question 2 : Le second problème, indépendant de Git.**

`DB_PASSWORD: "admin123"` : un mot de passe faible, de ceux qu'on trouve dans toutes les listes et qui se devine en quelques secondes. Il n'a même pas besoin d'avoir fuité pour être cassé. Et plus largement, des secrets écrits en dur dans le code, ce qui serait déjà une faute dans un dépôt privé.

**Question 3 : La première chose à faire.**

**Révoquer et remplacer les secrets**, avant de toucher au dépôt : régénérer la clé d'API chez le fournisseur d'e-mails et changer le mot de passe de la base. Un secret qui a fuité ne se cache pas, il se remplace. Ensuite, lire les journaux du fournisseur et de la base pour voir si quelqu'un s'en est servi (envoi de spam ou d'hameçonnage au nom de la startup, connexions inconnues). Nettoyer l'historique (`git filter-repo`) ne vient qu'après, et ne suffit jamais seul.

**Question 4 : Comment ranger ces deux valeurs ?**

Dans des **variables d'environnement**, jamais dans le code :

```js
module.exports = {
  MAIL_API_KEY: process.env.MAIL_API_KEY,
  DB_PASSWORD: process.env.DB_PASSWORD,
};
```

En local, un fichier `.env` listé dans `.gitignore`, avec un `.env.example` commité qui contient les noms sans les valeurs. En production, le gestionnaire de secrets de l'hébergeur. Le mot de passe de la base est long et aléatoire. Un scanner de secrets (gitleaks en pre-commit, protection au push de GitHub) bloque le prochain oubli avant qu'il parte.

## Cas 9 : Neuf lignes, combien de failles ?

```js
1  app.post('/api/updateUser', async (req, res) => {
2    const moi = jwt.decode(req.headers.authorization);
3
4    const champs = Object.entries(req.body.fields)
5      .map(([nom, valeur]) => nom + "='" + valeur + "'").join(', ');
6    await db.query("UPDATE users SET " + champs + " WHERE id=" + req.body.id);
7
8    console.log('update par', moi, 'cle =', process.env.JWT_SECRET);
9    res.json(await db.query("SELECT * FROM users WHERE id=" + req.body.id));
10 });
```

**Question 1 : Chaque faille, sa ligne, la règle et ce que fait l'attaquant.**

Failles de sécurité :

1. **Ligne 2, jeton non vérifié.** `jwt.decode` lit sans vérifier la signature, et le résultat n'est même pas contrôlé. Règle : lire et vérifier, ce n'est pas pareil (cas 3). L'attaquant envoie un jeton inventé, ou rien du tout : la route marche **sans être connecté**.
2. **Lignes 6 et 9, l'identifiant vient du corps de la requête.** Rien ne relie `req.body.id` à la personne connectée. Règle : l'identité vient du jeton, jamais du client (cas 1). L'attaquant modifie le compte de n'importe qui en changeant `id`.
3. **Lignes 4 et 5, `fields` accepte n'importe quelle colonne.** Règle : liste blanche des champs modifiables (cas 6). L'attaquant envoie `{ "role": "admin" }`, ou change l'e-mail d'un autre compte et lance « mot de passe oublié » pour le voler.
4. **Lignes 5, 6 et 9, injection SQL.** Les noms de colonnes, les valeurs et l'`id` sont collés dans le SQL. Règle : requêtes paramétrées (cas 7). Avec `"id": "0 OR 1=1"`, l'`UPDATE` modifie **tous** les comptes, et un `UNION` dans le `SELECT` permet de lire toute la base.
5. **Ligne 8, la clé de signature dans les journaux.** Règle : un secret ne s'écrit nulle part (cas 8). Quiconque lit les journaux (un collègue, l'outil de logs, un prestataire, une fuite) peut **signer de vrais jetons** pour n'importe quel compte, administrateur compris. Le contenu du jeton (`moi`) y est écrit aussi.
6. **Ligne 9, `SELECT *` renvoyé au client.** Règle : ne renvoyer que ce dont l'écran a besoin (étape 5 du TP). La réponse contient le hash du mot de passe, l'e-mail, le téléphone… et, avec l'injection, ceux des autres.

Défauts vus au bloc 1 :

1. **Ligne 1, l'URL.** Verbe dans l'URL (`updateUser`), pas de version, et `POST` pour une modification partielle. Il faut `PATCH /v1/users/me`.
2. **Aucune validation ni gestion d'erreur.** Sans `fields`, `Object.entries(undefined)` lève une erreur : 500, ou une requête qui reste sans réponse (Express 4 et `async`). Un utilisateur inexistant donne un `200` avec un tableau vide au lieu d'un `404`, et aucune erreur n'a le format `{ error: { code, message } }`.

**Question 2 : La plus grave ?**

L'**injection SQL de la ligne 6**, parce qu'elle s'ajoute à l'absence de vérification du jeton : n'importe qui sur Internet, sans compte, en **une seule requête**, peut réécrire tous les comptes. Par exemple `{ "id": "0 OR 1=1", "fields": { "password_hash": "<un hash qu'il connaît>" } }` lui donne le mot de passe de tous les utilisateurs, administrateurs compris. C'est à la fois une prise de contrôle totale et une destruction de données, irréversible sans sauvegarde. La fuite de `JWT_SECRET` est presque aussi grave, mais elle demande d'abord un accès aux journaux.

**Question 3 : La route réécrite.**

```js
const MODIFIABLES = ['prenom', 'nom', 'telephone']; // liste blanche, jamais role, email ni password_hash

app.patch('/v1/users/me', verifierJeton, async (req, res) => {
  // verifierJeton : jwt.verify (signature, algorithme imposé, exp), sinon 401, et pose req.user.id
  const body = req.body ?? {};
  const interdits = Object.keys(body).filter((k) => !MODIFIABLES.includes(k));
  if (interdits.length) return fail(res, 422, 'FIELD_NOT_ALLOWED', `Champs non modifiables : ${interdits.join(', ')}`);
  const champs = MODIFIABLES.filter((k) => k in body);
  if (!champs.length) return fail(res, 422, 'NOTHING_TO_UPDATE', 'Aucun champ à modifier');
  // + valider le type et la longueur de chaque valeur

  // Les noms de colonnes viennent de notre liste, les valeurs passent en paramètres.
  const sql = `UPDATE users SET ${champs.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
  await db.query(sql, [...champs.map((k) => body[k]), req.user.id]);

  console.log('profil modifié', { userId: req.user.id, champs }); // aucun secret, aucune valeur
  const [user] = await db.query('SELECT id, prenom, nom, created_at FROM users WHERE id = ?', [req.user.id]);
  res.json(user);
});
```

**Question 4 : Les consignes à donner à une IA.**

- « L'utilisateur courant vient uniquement du jeton vérifié avec `jwt.verify` (algorithme imposé, expiration). Jamais d'identifiant d'utilisateur lu dans le corps ou l'URL pour décider des droits. »
- « Uniquement des requêtes SQL paramétrées, aucune concaténation de texte venant du client, même pour les noms de colonnes. »
- « Liste blanche explicite des champs acceptés. Jamais de `...req.body` ni de `Object.entries(req.body)` envoyés vers la base. »
- « Ne jamais écrire dans les journaux ni renvoyer un secret, un jeton, un mot de passe ou un hash. Les `SELECT` listent leurs colonnes. »
- « Respecte nos conventions : `/v1`, ressources et méthodes REST, format `{ error: { code, message } }`, codes 400, 401, 403, 404, 422. Écris aussi les tests d'attaque : sans jeton, avec l'`id` d'un autre, avec `role`, avec une apostrophe. Ils doivent tous échouer. »

Et relire le code produit : la consigne réduit le risque, elle ne remplace pas la revue.
