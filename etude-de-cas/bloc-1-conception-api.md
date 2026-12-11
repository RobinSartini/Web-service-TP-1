# Études de cas, bloc 1 : conception d'API

## Cas 1 : Les routes de l'intranet

**Question 1 : Où est le problème ?**

Les URL contiennent des verbes (`get`, `delete`, `update`) et ne suivent aucune convention de nommage. L'action est écrite dans l'URL au lieu d'être portée par la méthode HTTP, et une suppression passe même par un GET.

**Question 2 : Quel dégât concret ?**

Sécurité. `GET /getStudentNotes?student=4&delete=true` supprime des notes avec un simple GET. Il suffit qu'un navigateur précharge le lien, qu'un robot d'indexation le suive ou qu'un aperçu de lien dans Teams l'ouvre pour effacer les notes d'un élève, sans que personne n'ait cliqué.

**Question 3 : Quel principe du cours s'applique ?**

REST : des ressources et des méthodes HTTP qui portent l'action. Un GET doit être sûr, c'est-à-dire qu'il ne modifie jamais rien.

**Question 4 : Réécrivez les cinq routes.**

```text
GET     /v1/students
DELETE  /v1/students/4
GET     /v1/notes
PATCH   /v1/notes/{id}
GET     /v1/students/4/notes
```

**Question 5 : Le danger de la dernière ligne ?**

C'est un GET qui supprime. Les GET sont rejoués, mis en cache, préchargés et enregistrés dans les logs et l'historique, parce que tout le monde les considère comme sans effet. Ici, n'importe lequel de ces mécanismes efface des notes.

## Cas 2 : La place F7

**Question 1 : Où est le problème ?**

L'API répond `200 OK` alors que la réservation a échoué, et l'erreur est un code opaque. L'appli regarde le statut, voit 200 et affiche « Réservation confirmée ».

**Question 2 : Quel dégât concret ?**

Deux clients se présentent pour la même place F7, et l'un d'eux a payé une place qu'il n'a pas. Il faut le rembourser et gérer sa colère au guichet. Une salle pleine un samedi soir peut produire plusieurs collisions de ce genre.

**Question 3 : Quel principe du cours s'applique ?**

Les codes de statut HTTP disent la vérité. Les erreurs sont explicites : elles disent ce qui s'est passé et quoi faire.

**Question 4 : Réécrivez la réponse complète.**

```http
HTTP/1.1 409 Conflict
Content-Type: application/json

{
  "error": {
    "code": "SEAT_ALREADY_BOOKED",
    "message": "La place F7 vient d'être réservée par quelqu'un d'autre. Choisissez une autre place."
  }
}
```

**Question 5 : Que voulait dire E42 ? Qui est censé le savoir ?**

Sans doute « place déjà prise », mais seul le développeur back le sait. Le front, le testeur et l'utilisateur ne peuvent rien en faire. Le code doit être lisible (`SEAT_ALREADY_BOOKED`) et accompagné d'un message.

Il y a un deuxième problème caché : deux réservations simultanées. Il faut une contrainte d'unicité en base sur le couple séance + place, parce que c'est la seule façon de garantir qu'un seul des deux gagne, même si les deux requêtes ont vérifié « libre » au même instant.

## Cas 3 : La page d'accueil met 9 secondes

**Question 1 : Où est le problème ?**

La route lit et renvoie tous les produits (`SELECT *` sans `LIMIT`), alors que la page n'en affiche que 12.

**Question 2 : Quel dégât concret ?**

Scalabilité et prix. 80 000 produits × environ 1 Ko, cela fait 80 Mo lus et envoyés à chaque affichage de la page d'accueil, pour n'en montrer que 12. Avec 100 visiteurs en même temps, 8 Go transitent. La base est saturée pour tout le monde, la bande passante coûte cher, et sur un mobile en 4G la page ne finit jamais de charger.

**Question 3 : Quel principe du cours s'applique ?**

La pagination, avec une taille par défaut et un maximum imposé par le serveur.

**Question 4 : La requête du front et la réponse de l'API.**

```http
GET /v1/products?limit=12
```

```json
{
  "data": [ { "id": 1, "name": "...", "priceCents": 1990 } ],
  "nextCursor": 12
}
```

Côté base : `SELECT id, name, price_cents FROM products WHERE id > ? ORDER BY id LIMIT 12`. C'est la base qui doit lire moins de lignes, pas le code qui découpe après coup.

**Question 5 : Le front demande 500 000 produits d'un coup ?**

L'API plafonne à son maximum (100 par exemple) et renvoie 100 produits avec le curseur de la page suivante. Ce n'est jamais le client qui décide combien de lignes la base doit lire.

## Cas 4 : Trois dons de 20 €

**Question 1 : Où est le problème ?**

Le serveur ne peut pas reconnaître qu'un envoi est le réessai d'un envoi précédent. Chaque POST crée donc un nouveau don et déclenche un nouveau débit.

**Question 2 : Quel dégât concret ?**

Prix. Léa est débitée de 60 € au lieu de 20 €. Il faut la rembourser à la main et payer les frais bancaires des remboursements, et elle ne fera plus confiance à l'appli. Sur des milliers de dons faits dans le train ou le métro, cela fait des centaines de doubles débits par mois.

**Question 3 : Quel principe du cours s'applique ?**

L'idempotence. Un POST n'est pas idempotent par nature, donc on le rend idempotent avec une clé d'idempotence.

**Question 4 : La solution étape par étape.**

1. L'appli génère un identifiant unique (UUID) au moment où Léa valide, avant le premier envoi. Elle l'envoie dans l'en-tête `Idempotency-Key` et renvoie la même clé à chaque réessai.
2. Au premier envoi, le serveur ne connaît pas la clé. Il l'enregistre, crée le don, débite la carte, puis stocke la réponse avec la clé.
3. Au deuxième envoi, le serveur connaît déjà la clé. Il ne débite rien et renvoie la réponse stockée, à l'identique. L'appli affiche « don confirmé » une seule fois.
4. Une requête sans clé est refusée avec un `400`.

**Question 5 : Que se passe-t-il si le débit échoue ?**

Le don est enregistré avant le débit. Si le débit échoue (carte refusée, banque injoignable), le don reste en base sans argent derrière, et la cagnotte affiche 20 € qui n'existent pas. Il faut enregistrer le don comme `en_attente`, débiter, puis le passer à `payé` si le débit réussit ou à `échoué` sinon. Dans ce cas, on renvoie une erreur claire (`402` ou `502`) et non un `201`.

## Cas 5 : La fiche du conducteur

**Question 1 : Où est le problème ?**

L'API renvoie toute la ligne de la base, alors que l'écran n'a besoin que du prénom et de la note.

**Question 2 : Quel dégât concret ?**

Sécurité et RGPD. En appelant `/v1/drivers/1`, `/2`, `/3`…, n'importe qui récupère en une nuit le téléphone, l'adresse personnelle, l'IBAN et le numéro de permis de tous les conducteurs. Cela ouvre la porte au harcèlement, à l'usurpation d'identité et à la fraude. Le hash du mot de passe peut être cassé hors ligne, et la CNIL peut infliger une amende.

**Question 3 : Quel principe du cours s'applique ?**

Ne renvoyer que ce dont l'écran a besoin : c'est la minimisation des données, avec une liste blanche des champs.

**Question 4 : Classez les 8 champs.**

| Visible par tous | Réservé au conducteur lui-même | Ne sort jamais de l'API |
| --- | --- | --- |
| `id`, `firstName`, `rating` | `phone`, `homeAddress`, `iban`, `licenseNumber` | `passwordHash` |

**Question 5 : « Ce n'est pas grave, le front ne les affiche pas. »**

La réponse HTTP est lisible par n'importe qui : avec les outils développeur du navigateur, avec curl, ou en interceptant le trafic de l'appli. Ne pas afficher une donnée, ce n'est pas la protéger. Une donnée envoyée est une donnée publiée.

## Cas 6 : La facture de mars

**Question 1 : Où est le problème ?**

L'API est ouverte, sans aucune limite, et chaque requête déclenche un appel payant chez le fournisseur. Personne ne peut empêcher un client de l'appeler en boucle.

**Question 2 : Quel dégât concret ?**

Prix. Prenons 1 000 visiteurs sur la page du partenaire pendant une heure, avec un appel par seconde chacun : cela fait 3,6 millions d'appels × 0,002 €, soit 7 200 € pour une seule heure.

**Question 3 : Quel principe du cours s'applique ?**

La limitation de débit (rate limiting) et le cache.

**Question 4 : Que mettez-vous en place ?**

- **Qui est compté** : chaque client, grâce à une clé d'API obtenue par une inscription gratuite. On sait ainsi qui consomme, et on peut couper un abus sans gêner les autres.
- **Quelle limite** : par exemple 60 requêtes par minute et par clé, ce qui suffit largement à un site météo normal.
- **Ce que l'API répond au-delà** : `429 Too Many Requests`, avec l'en-tête `Retry-After: 30` et un message qui demande d'attendre.

**Question 5 : Une école de 800 étudiants derrière une seule IP ?**

Les 800 étudiants se partagent la même limite. Dès que quelques-uns utilisent l'API, toute l'école est bloquée alors qu'aucun n'abuse. C'est pour cela qu'il vaut mieux compter par clé d'API ou par utilisateur plutôt que par adresse IP.

**Question 6 : La météo de Lyon change-t-elle toutes les secondes ?**

Non, elle change au mieux toutes les quelques minutes. Il faut donc un cache par ville, de 10 minutes par exemple. Que Lyon soit demandée 10 fois ou 10 millions de fois, le fournisseur n'est appelé que 6 fois par heure pour Lyon. On ajoute aussi `Cache-Control: max-age=600` pour que les navigateurs ne redemandent pas.

## Cas 7 : La mise à jour du 3 mars

**Question 1 : Chaque ligne est-elle cassante ?**

- Ajout de `currency` : **non cassant**. Une appli installée il y a six mois ignore simplement un champ qu'elle ne connaît pas.
- Renommage de `balance` en `availableBalance` : **cassant**. L'ancienne appli lit `balance`, reçoit `undefined`, et affiche un solde vide ou à 0 €, voire plante.
- Suppression de `iban` : **cassant**. L'écran « mon RIB » de l'ancienne appli est vide ou plante. « Peu utilisé » ne veut pas dire « pas utilisé ».
- Nouveau paramètre obligatoire `reason` : **cassant**. L'ancienne appli n'envoie pas `reason`, donc tous ses virements sont refusés.
- Nouvelle route `/cards` : **non cassant**. L'ancienne appli ne l'appelle pas, rien ne change pour elle.

**Question 2 : Quel dégât concret pour la banque ?**

4 000 appels au support à environ 5 € l'appel, soit 20 000 € en une journée. Des clients ne peuvent plus faire de virement ni voir leur solde. Pour une banque, c'est aussi un risque d'image, et peut-être un signalement au régulateur.

**Question 3 : Quel principe du cours s'applique ?**

Le versionnement. On ne casse jamais une version publiée : les changements cassants vont dans une nouvelle version, et l'ancienne est dépréciée avec un délai annoncé.

**Question 4 : Réécrivez le plan de mise à jour.**

- **Dans la v1** : l'ajout de `currency`, la route `/cards`, le champ `availableBalance` en plus de `balance`, et `reason` rendu optionnel.
- **Dans une v2** : la suppression de `balance`, `reason` obligatoire, et la suppression de `iban` si elle est vraiment voulue.
- **Ce que devient la v1** : elle continue de tourner. On la marque dépréciée avec les en-têtes `Deprecation` et `Sunset` et une date annoncée, par exemple 6 mois plus tard. Entre-temps, on suit combien d'applis l'utilisent encore et on force la mise à jour de l'appli. La v1 n'est coupée qu'à la date annoncée.

**Question 5 : La ligne 2 sans rien casser ?**

On ajoute `availableBalance` et on garde `balance` avec la même valeur. Les nouvelles applis lisent le nouveau champ, les anciennes continuent de lire l'ancien.

## Cas 8 : La conversation

**Question 1 : Où est le problème ?**

Il n'y a aucun contrat écrit. Le format a été décidé à l'oral (« en gros »), puis changé sans prévenir la personne qui l'utilise.

**Question 2 : Quel dégât concret ?**

Trois semaines de travail front ont été faites sur un format faux. Tous les écrans affichent un prix multiplié par 100 (« 2490 € » au lieu de 24,90 €) et une date invalide. Si c'était parti en production, les clients auraient vu des prix absurdes. Il faut maintenant des jours de correction et de nouveaux tests.

**Question 3 : Quel principe du cours s'applique ?**

Le contrat d'API d'abord (OpenAPI), écrit avant le code, avec les noms de champs, les unités et les formats précisés.

**Question 4 : Qu'aurait-il fallu produire le premier jour ?**

Un contrat OpenAPI dans le dépôt, relu par Sarah et Tom avant d'écrire une ligne de code. Pour cette route :

```yaml
/v1/orders/{id}:
  get:
    responses:
      "200":
        content:
          application/json:
            schema:
              type: object
              properties:
                id:          { type: integer }
                amountCents: { type: integer, description: "Prix TTC en centimes d'euro", example: 2490 }
                currency:    { type: string, example: "EUR" }
                createdAt:   { type: string, format: date-time, description: "ISO 8601 UTC", example: "2026-11-20T10:15:00Z" }
      "404":
        description: Commande inexistante
```

**Question 5 : Relevez tous les malentendus.**

1. « {price, date} en gros » : les noms de champs ne sont pas fixés. `price` est devenu `amount_cents` et `date` est devenu `created`.
2. L'unité du prix : Tom renvoie des centimes, Sarah affiche des euros.
3. Le format de la date : Tom renvoie un timestamp Unix en secondes, alors que le front attend une date lisible (ou des millisecondes en JavaScript).
4. La devise n'est précisée nulle part.
5. La convention de nommage : `amount_cents` est en snake_case, alors que le front attendait du camelCase.
6. Le changement a été annoncé à la mauvaise personne : Karim a été prévenu, pas Sarah, qui utilise le champ.
7. Un champ renommé « depuis lundi » est un changement cassant, publié sans version et sans document de référence.

## Cas 9 : Le test qui dit toujours oui

**Question 1 : Où est le problème ?**

Le test vérifie seulement le code de statut, pas le montant. Tant que la route répond 200, il ne peut pas échouer.

**Question 2 : Quel dégât concret ?**

Prix. On perd 4,50 € sur chaque panier de 50 € avec le code promo. Avec 1 000 commandes par mois, cela fait 4 500 € par mois, donc 9 000 € perdus pendant les deux mois où le test était vert.

**Question 3 : Quel principe du cours s'applique ?**

Un test vérifie le résultat métier, pas seulement le statut. Un test doit aussi pouvoir échouer, et on le vérifie en sabotant volontairement le code.

**Question 4 : Réécrivez ce test.**

```js
test('le panier de 50 € avec BIENVENUE10 coûte 45 €', async () => {
  const cart = await createCart({ items: [{ productId: 1, priceCents: 5000, quantity: 1 }] });
  const res = await api.post(`/v1/carts/${cart.id}/checkout`, { promoCode: 'BIENVENUE10' });
  expect(res.status).toBe(200);
  expect(res.body.discountCents).toBe(500);
  expect(res.body.totalCents).toBe(4500);
});
```

**Question 5 : Deux autres cas à tester.**

- Un code promo inconnu ou expiré : la route renvoie une erreur `422`, et le total reste à 50 €.
- Un double checkout, ou le même code envoyé deux fois : la remise n'est appliquée qu'une seule fois et le total reste à 45 €. C'est exactement le bug qu'on a eu en production.

## Cas 10 : Sept lignes, combien de problèmes ?

**Question 1 : Listez tous les problèmes, avec le principe du cours.**

1. L'utilisateur complet est renvoyé (`user: user`), avec le hash du mot de passe, l'e-mail, le téléphone… Principe : ne renvoyer que ce dont l'écran a besoin.
2. N'importe qui peut lire les commandes de n'importe qui en changeant `id`, car rien ne vérifie que l'appelant est bien ce client. Principe : sécurité et contrôle d'accès.
3. Un identifiant inexistant fait planter la route au lieu de renvoyer un 404. Principe : gestion des erreurs et codes de statut.
4. Toutes les commandes sont renvoyées, sans pagination. Principe : pagination et scalabilité.
5. L'entrée n'est pas validée : `id` peut être absent, du texte ou négatif. Principe : valider les données à l'entrée de l'API.
6. Il y a un verbe dans l'URL (`getUserOrders`), l'identifiant est dans la query au lieu du chemin, et aucune version n'est indiquée. Principe : REST et versionnement.

**Question 2 : Si l'identifiant n'existe pas, ligne par ligne ?**

1. `findById(999)` ne trouve rien et renvoie `null`.
2. `user.id` essaie de lire une propriété de `null`, ce qui lève une `TypeError`.
3. Rien n'attrape cette erreur. Au mieux, le framework répond un `500`. Au pire (Express 4 avec une fonction `async`), la requête reste sans réponse jusqu'au timeout, et la promesse rejetée non gérée peut arrêter le processus Node. Un seul appel avec un mauvais identifiant fait alors tomber l'API pour tout le monde.

Le client aurait dû recevoir un `404` avec un message clair.

**Question 3 : Classez du plus grave au moins grave.**
Les problèmes sont déjà classés dans la liste de la question 1.

- **La fuite de données (1 et 2)** passe en premier parce qu'elle est irréversible : une donnée qui a fuité ne se récupère pas, et l'entreprise en est légalement responsable (RGPD).
- **Le plantage (3)** vient ensuite : il touche la disponibilité pour tous les utilisateurs, et une seule requête suffit à le déclencher.
- **L'absence de pagination (4)** est une bombe à retardement : elle ne fait mal qu'avec la croissance, mais ce jour-là, elle fera mal.
- **La validation (5)** aggrave le point 3.
- **Le nommage (6)** ne casse rien aujourd'hui, mais il rend l'API difficile à deviner et à faire évoluer.

**Question 4 : Réécrivez la route entière.**

```js
app.get('/v1/users/:id/orders', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id < 1) return fail(c, 400, 'INVALID_ID', "L'identifiant doit être un entier positif");
  if (c.get('currentUserId') !== id) return fail(c, 403, 'FORBIDDEN', 'Vous ne pouvez consulter que vos propres commandes');

  const user = await db.users.findById(id, { select: ['id', 'firstName'] });
  if (!user) return fail(c, 404, 'USER_NOT_FOUND', 'Aucun utilisateur avec cet identifiant');

  const limit = Math.min(Math.max(parseInt(c.req.query('limit')) || 20, 1), 100);
  const cursor = parseInt(c.req.query('cursor')) || 0;
  const orders = await db.orders.find(
    { userId: id, id: { gt: cursor } },
    { select: ['id', 'status', 'totalCents', 'createdAt'], orderBy: 'id', limit }
  );

  return c.json({
    user,
    data: orders,
    nextCursor: orders.length === limit ? orders.at(-1).id : null,
  });
});
```
