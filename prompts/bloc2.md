# Prompts — bloc 2

---

on attaque le bloc 2 du tp miamzy, c'est sur la securité de l'api cette fois. y'a 12 etapes je te les donne au fur et a mesure. avant de commencer, app.ts commence a etre enorme, tu peux le decouper en un fichier de routes par ressource ? sans rien changer au comportement

---

etape 1 comptes et roles. faut un role client / livreur / admin sur les users, une inscription, et les mots de passe hachés. le prof a dit que sha256 c'est pas bien pour les mdp c vrai ? et faut pas qu'on puisse s'inscrire admin en mettant role: admin dans le body

---

fais moi aussi le tableau role / droits pour le DECISIONS.md, qui peut faire quoi sur chaque route

---

etape 2 la connexion qui rend un jeton. POST /v1/auth/login qui renvoie un jwt de 15 min max, et toutes les routes renvoient 401 sans jeton sauf login et register. je mets quoi dans le jwt ? et la clé je la mets ou

---

le prof a dit que si le login repond plus vite quand l'email existe pas ca permet de deviner les comptes, c'est le cas chez nous ?

---

etape 3 faut prouver qu'on peut pas modifier le jeton. fais les tests : jeton dont on change le role a la main, jeton sans signature (alg none), jeton signé avec une autre clé. tous en 401 et rien de modifié en base

---

etape 4 chacun ses commandes. la un client peut lire la commande de n'importe qui en changeant l'id dans l'url. faut que l'identité vienne du jeton et plus du body. on renvoie 403 ou 404 quand c'est la commande d'un autre ?

---

y'a un truc bizarre, si je rejoue la Idempotency-Key d'un autre client sur sa commande je recupere son paiement, c normal ?

---

etape 5 des routes reservées. faut une route admin qui liste toutes les commandes, et le livreur doit pouvoir passer une commande a delivered. je veux pas mettre un if sur le role dans chaque route, y'a moyen de tout mettre au meme endroit ? et si on oublie une route elle doit etre refusée par defaut

---

etape 6 la force brute sur le login. le rate limit du tp1 c'est par ip donc on peut changer d'ip. faut bloquer le compte apres 5 echecs, 429 avec Retry-After, meme avec le bon mot de passe. et faut logger les echecs mais sans le mdp evidemment

---

si on bloque que les emails qui existent ca dit a l'attaquant quels comptes existent non ?

---

etape 7 l'assignation de masse. faut une route pour modifier son profil (prenom et tel seulement) et que envoyer "role": "admin" serve a rien. pareil sur la commande, le prix et le statut envoyés par le client doivent etre ignorés. on rejette les champs inconnus en 422 ou on les ignore ? les applis du tp1 envoient encore userId

---

fais le tableau des routes d'ecriture pour DECISIONS, champs lus / valeurs permises / calculé par le serveur

---

etape 8 une recherche de resto par nom, GET /v1/restaurants?q=piz. faut que ' OR '1'='1 renvoie rien. et le prof a parlé du % dans un LIKE aussi, si qqn tape juste % ca renvoie toute la table ?

---

les restos s'appellent tous "Restaurant 1", "Restaurant 2" dans le seed, du coup ?q=piz renvoie rien lol. met des vrais noms avec quelques pizzerias

---

relis le contrat openapi, j'ai l'impression y'a un probleme sur la route des paiements, swagger editor me met une erreur

---

etape 9 aucun secret dans le code. les mdp du seed (motdepasse1 a motdepasse20) sont ecrits en dur et ils sont deja dans l'historique git. on fait comment ? on reecrit l'historique ? et faut que le serveur refuse de demarrer si la clé jwt est trop courte

---

etape 10 un jeton partenaire en lecture seule pour une appli de stats de restaurateurs. il doit lire les commandes d'un seul resto, rien modifier, et on doit pouvoir lui couper l'acces sans toucher aux autres. un jwt ca se revoque pas non ? comment on fait

---

etape 11 les tests de securité. regarde ce qu'on a deja comme tests et dis moi quelle attaque du cours a pas encore le sien. chaque test doit verifier le refus ET que rien a bougé en base. et mets a jour le readme : lancer l'api, lancer les tests, et les comptes de demo

---

etape 12 bonus : un ecran ou le client autorise lui meme une appli a lire ses commandes, avec refuser / autoriser, et une route pour qu'il retire son accord apres. pas besoin de tout oauth, juste l'idee

---

je trouve pas les images dans mon file explorer ?
