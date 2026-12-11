# Prompts

---

j'ai un tp de web service a faire, c'est une api pour une appli de livraison de bouffe (miamzy). y'a plusieurs etapes de 0 a 8 je te les donnerai au fur et a mesure. on doit choisir le langage et la bdd nous meme. moi je voudrais un truc simple en ts, pas envie d'installer postgres ou docker. tu me conseilles quoi ?

---

ok pour hono + sqlite. par contre si possible je veux pas de build, j'ai vu que node peut lancer du ts direct maintenant c vrai ? fais moi le setup de base avec package.json, tsconfig, et un npm start qui marche

---

on doit ecrire le contrat openapi AVANT le code. fais moi un openapi.yaml avec les routes pour les commandes, les restos, les users et les paiements. les prix en centimes pas en euros stp

---

etape 1 : faut que la bdd se remplisse toute seule au premier lancement. genre 20 users, 20 restos avec 5 plats chacun et 5000 commandes. et le prix de la commande c'est le serveur qui le calcule pas le client

---

c'est lent a remplir non ? ca prend plusieurs secondes chez moi

---

etape 2 la gestion d'erreur. le prof veut un format unique pour toutes les erreurs. genre { error: { code, message } }. et faut bien faire la diff entre 400 404 et 422 je sais jamais lequel mettre

---

quand je fais un curl sur une route qui existe pas j'ai le "404 Not Found" en texte de hono, je veux le meme format json que les autres erreurs

---

etape 3 pagination sur GET /v1/orders. 20 par defaut, max 100. le prof a dit que l'offset c'est nul a grosse echelle donc fais avec un curseur. et si qqn demande limit=100000 on refuse ou on plafonne ?

---

etape 4 le paiement, faut que si l'appli renvoie 2 fois la meme requete (genre reseau qui coupe) on paye pas 2 fois. le prof a parlé d'idempotency key. je comprends pas c le client ou le serveur qui genere la key ?

---

ok et du coup si on rejoue avec la meme clé on renvoie quoi ? un 409 ou la meme reponse que la 1ere fois ?

---

etape 5 la table users doit avoir email, tel, password_hash etc mais GET /v1/users/:id doit renvoyer que l'id le prenom et la date de creation. et attention dans les commandes aussi y'a le user dedans faut pas que ca fuite

---

etape 6 rate limit, 60 req/min par ip, 429 au dela avec le Retry-After. pas de lib externe si possible. et faut que je reponde a la question "et si on avait 3 serveurs" dans le journal

---

etape 7 on doit ajouter un code promo sur la creation de commande SANS casser les 40000 applis deja installées. faut faire une v2 ?

---

etape 8 les tests. je veux pas installer jest, node:test ca suffit ? fais les tests qui couvrent ce qu'on a fait (double paiement, pagination, fuite de données, erreurs, promo, rate limit). et les tests doivent pas lancer le serveur

---

npm test plante sur le test du rate limit, je crois que les tests d'avant ont deja consommé les 60 requetes

---

npm run typecheck me sort une erreur sur db.ts ligne 40 "Property 'get' does not exist" jsp pourquoi

---

faut aussi remplir DECISIONS.md, c'est un tableau etape /ce qu'on a decidé / pourquoi / ce qu'on a ecarté. remplis le avec ce qu'on a fait, ecris le simplement comme si c'etait moi

---

y'a aussi les etudes de cas a faire dans REPONSES.md, je te colle l'enoncé. reponds aux 5 questions pour chaque cas, pas trop long

---

et le readme, juste comment lancer le projet + quelques curl d'exemple. rajoute la commande pour la rafale de 200 requetes de l'etape 6 aussi

---

relis tout le projet et dis moi si y'a des trucs qui collent pas entre openapi.yaml, le code et DECISIONS.md avant que je rende

---

etudes de cas bloc 2 (securite) : repond a ces questions dans une branche a partir de main "etude de cas" ou un truc comme ca, met l'etude de cas deja faite (REPONSES.md) et celle que tu vas faire la, en les rennomant pour qu'on puisse les differencier, met les dans un dossier etude de cas.
