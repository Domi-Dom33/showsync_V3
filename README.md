# ShowSync V5 — showsync.regiedom.fr

Conduite de spectacle synchronisée. **Le serveur est l'horloge maître** : le show tourne sur le serveur
(pas sur le poste Chef), chaque page calcule ses comptes à rebours avec l'heure du serveur — jamais celle du téléphone.
Fonctionne en local comme en 4G.

| URL | Page |
|---|---|
| `/` | Accueil : 2 cartes ENTRER COMME CHEF / ENTRER COMME OPÉRATEUR |
| `/chef` | **Page Chef uniquement** (`public/chef.html`) |
| `/operateur` | **Page Opérateur uniquement** (`public/operateur.html`) — le serveur n'envoie que les tops du poste |

## Structure
```
server/server.js           serveur Node sans dépendance (horloge, moteur du show, SSE, API, sauvegarde)
server/shows.default.json  shows de départ (clôture, Noël, Été) + tops « avant le show »
public/*.html              les 3 pages prêtes à servir (HTML + CSS + JS intégrés)
web/                       sources React/Tailwind des pages (look maquette An Limiè)
deploy/deploy.sh           installation /opt/showsync + service systemd
deploy/apache-showsync.conf  reverse proxy Apache (avec réglage SSE)
```

## Déployer
```bash
git pull
sudo bash deploy/deploy.sh      # copie vers /opt/showsync et redémarre le service showsync
```
Puis tester https://showsync.regiedom.fr/chef et https://showsync.regiedom.fr/operateur.
L'état (show choisi, éditions, tops lancés, standby…) est sauvegardé dans `/opt/showsync/data/state.json`.

## Modifier les pages
```bash
cd web && npm install && npm run build   # régénère public/index.html, chef.html, operateur.html
```

## Règles de fonctionnement
- **Bouton unique** « ▶ LANCER LE TOP SUIVANT » : lance les tops un par un, dans l'ordre.
- **Lancer ce top** (sur un top précis) : le top part maintenant, ceux d'avant sont marqués passés, les suivants sont décalés du retard.
- **GO SHOW** : le seul départ du show, identique en vrai et en Show test. Décompte T-10 sur tous les postes (concernés ou non), puis le premier top part quoi qu'il arrive (heure, standby) et toute la conduite se cale dessus. Rien ne part seul avant. « Annuler » ou Stop pendant le décompte annule.
- **Timeline en Show test** : cliquer un top arrête le temps et le choisit ; « Reprendre » repart de ce top avec un T-10.
- Les tops passés quittent la liste. Ajouter ou modifier un top : EDIT. Une ligne « Note du Chef » reste dans EDIT.
- **Top sans temps** (case « Sans temps » dans Ajouter un top ou EDIT) : aucun compte à rebours, ne part jamais seul. Le Chef clique « 📣 DONNER LE TOP » ;
  le chrono, le mode AUTO/MANUEL et les autres tops ne bougent pas. L'heure est facultative et seulement indicative (« vers 20:25 »). En JSON : `"free": true`.
- **AUTO** : les tops partent seuls à leur heure. **MANUEL** (✋ CHEF PREND LA MAIN) : à T-10 le chrono s'arrête et attend le Chef ;
  « RELANCER LE TOP » repart de T-10 à T-0 puis repasse en AUTO. Les opérateurs voient « SHOW EN MANUEL ».
- **Standby obligatoire** (case à cocher) : s'il manque un standby à T-10, le top ne part pas, le show passe en « Chef prend la main » et tout attend. Quand le Chef valide, le décompte repart de T-10, les tops suivants sont décalés d'autant et le show repasse en AUTO. Vaut aussi en Show test.
  Le Chef peut valider un standby à la main en touchant le poste.
- **Show test** (case à cocher) : répétition. « ▶ GO SHOW » démarre au premier top ; le Chef peut aussi lancer le top de son choix : l'heure du show saute alors à ce top (en avant ou en arrière) et les suivants se recalent aux délais réels. Reset = début du test. En quittant, le show réel revient au tout début.
- **Pause** fige les chronos (live et test), reprise sur le même bouton. **Stop** efface « TOP LANCÉ » (et arrête le test).
- **Demander + de temps** (10 s → 5 min) : envoyé au Chef, qui accepte (le top et les suivants décalent) ou refuse.
- Couleurs : jaune = test, orange = à 1 min, rouge = à 10 s. Alertes à 3 min et 1 min. Page Chef : à T-10, le top concerné et le cadre « Prochain top » clignotent en rouge. Page Opérateur (seulement les postes concernés) : clignotement orange de T-60 à T-10, rouge de T-10 au GO ; le GO se valide tout seul (AUTO ou Chef).
- **Page Opérateur** : deux boutons, STANDBY et DEMANDER DU TEMPS. Côté Chef, la ligne du poste clignote : vert 10 s pour un standby, orange jusqu'à la réponse pour une demande de temps.
- **UTC** : Paris / Martinique / Martinique -1h / Martinique +1h — l'heure de début est lue dans ce fuseau.
- **Synchronisation Serveur** (un clic, sans menu) : re-synchronise immédiatement tous les téléphones sur l'heure serveur. Voyants : vert = bien synchro, orange = décalage, rouge = déconnecté.
