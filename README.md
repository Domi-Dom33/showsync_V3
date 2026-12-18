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
- **Alertes des postes** : bouton « Activer les alertes » (une fois par téléphone). À T-2 min sans STANDBY, puis à T-20 : double bip, vibration et notification, même téléphone verrouillé. Pareil pour un FIN OK demandé et pour « à toi de lancer ». iPhone : notifications seulement avec l'icône ajoutée à l'écran d'accueil (iOS 16.4+), pas de vibration depuis la page. Web Push sans dépendance (`server/push.js`), abonnements et clés dans `data/push.json` ; le serveur doit pouvoir sortir en https.
- **Bips** : un par seconde de T-10 au GO (Chef et postes concernés ; tous les postes au GO SHOW), un long au départ. Silencieux tant que le top est retenu ou en pause. Coupable sur chaque appareil.
- **SHOW RÉEL** (avant le départ) : arme le départ automatique. À T-10 de l'heure prévue du premier top, le décompte part seul sur tous les postes et le show démarre à l'heure exacte. Annulable avant et pendant le décompte ; GO SHOW demande alors une confirmation. Refusé si l'heure est déjà passée ; si le serveur était arrêté à l'heure dite (plus de 30 s), rien ne part et le Chef est prévenu. Sans date dans EDIT, c'est le prochain passage de cette heure.
- **GO SHOW** : le départ immédiat du show, identique en vrai et en répétition. Décompte T-10 sur tous les postes (concernés ou non), puis le premier top part quoi qu'il arrive (heure, standby) et toute la conduite se cale dessus. Rien ne part seul avant (sauf SHOW RÉEL armé). « Annuler » ou Stop pendant le décompte annule.
- **Timeline** : toujours visible en bas d'écran, avec une barre qui avance pendant le show (elle s'arrête en pause ou quand un top attend le Chef). La barre se glisse : l'heure du show suit, et au lâcher le show continue de là (sans lancer de top, jamais à moins de 10 s du suivant, annulable 12 s). Cliquer un top le choisit sans rien changer au show ; « Reprendre à… » repart de ce top avec un T-10 sur tous les postes (annulable).
- **Liste des tops** : tout reste affiché. La colonne de gauche dit où on en est (✅ fait et à quelle heure, ▶ en cours depuis…, PROCHAIN, à venir), et la liste suit toute seule. Ajouter ou modifier un top : EDIT. Une ligne « Note du Chef » reste dans EDIT.
- **Top sans temps** (case « Sans temps » dans Ajouter un top ou EDIT) : aucun compte à rebours, ne part jamais seul. Le Chef clique « 📣 DONNER LE TOP » ;
  le chrono, le mode AUTO/MANUEL et les autres tops ne bougent pas. L'heure est facultative et seulement indicative (« vers 20:25 »). En JSON : `"free": true`.
- **AUTO** : tout s'enchaîne à l'heure, standby ou FIN OK donnés ou non. **CHEF PREND LA MAIN** : chaque top s'arrête à T-10 et c'est le Chef qui donne le GO, quoi qu'il arrive : GO confié à un poste, standby, FIN OK et ⚡ ne lancent plus rien, et un T-10 lancé par un poste s'arrête. Il clignote chez le Chef mais pas sur les postes ; GO TOP relance T-10, les postes clignotent, puis GO. On reste dans ce mode jusqu'au clic sur AUTO.
  Le Chef peut valider un standby à la main en touchant le poste.
- **GO confié à un poste** (menu « GO : … » sur chaque ligne de la liste, ou « Qui donne le GO » dans EDIT) : en AUTO, ce top s'arrête à T-10 et attend le GO TOP de ce poste. Son GO relance T-10 sur les postes concernés, puis le top part ; il peut encore « RETENIR » pendant ces 10 s. Les tops prévus à la même seconde partent avec. Le Chef peut donner le GO à sa place (2 clics) ; cliquer AUTO ne le donne jamais. GO SHOW et « Reprendre à… » restent au Chef et n'attendent pas ce poste.
  Son top ne s'arrête pas (T-10 et GO tout seuls à l'heure) s'il a déjà donné le FIN OK du top d'avant ; si personne n'est désigné pour ce FIN OK, son standby suffit. Il peut « Reprendre la main » avant, ou RETENIR pendant le T-10. Un standby validé par le Chef à sa place ne compte pas.
- **Répétition** : même GO SHOW que le vrai show, puis Reset pour revenir au début. (L'ancien mode « Show test » n'a plus de bouton.)
- **Pause** fige les décomptes ; les heures réelles des tops à venir reculent seconde par seconde et un bandeau donne la durée de la pause. Reprise sur le même bouton. **Stop** efface « TOP LANCÉ » (et arrête le test).
- **Demander + de temps** (10 s → 5 min) : envoyé au Chef, qui accepte (le top et les suivants décalent) ou refuse.
- Couleurs : jaune = test, orange = à 1 min, rouge = à 10 s. Alertes à 3 min et 1 min. Page Chef : à T-10, le top concerné et le cadre « Prochain top » clignotent en rouge. Page Opérateur (seulement les postes concernés) : la fenêtre clignote en rouge de T-10 au GO ; le GO se valide tout seul (AUTO ou Chef).
- **Page Opérateur** : deux boutons, STANDBY et DEMANDER DU TEMPS. Côté Chef, la ligne du poste clignote : vert 10 s pour un standby, orange jusqu'à la réponse pour une demande de temps.
- **UTC** : Paris / Martinique / Martinique -1h / Martinique +1h — l'heure de début est lue dans ce fuseau.
- **Synchronisation Serveur** (un clic, sans menu ; aussi sur la télécommande) : re-synchronise immédiatement tous les téléphones sur l'heure serveur. Voyants : vert = bien synchro, orange = décalage, rouge = déconnecté.

## Affichage
- **Téléphone / iPad, page Chef** : télécommande. Décompte du prochain top fixe en haut, GO SHOW / GO TOP fixe en bas, timeline (toucher un top ouvre son détail, sans rien changer au show) et les autres boutons au milieu. Aucun réglage : ils se font sur ordinateur.
- **Toujours en sombre** (show de nuit), sur toutes les pages et tous les postes : pas de mode clair.
- **Plein écran des postes et de la télécommande** : bouton « ⛶ Plein écran » ; sur iPhone, il explique l'ajout à l'écran d'accueil.
- **Notes** (📌) : de vrais tops (liste, décompte, GO aux postes cochés, ou aucun poste), affichés en étiquettes au-dessus ou en dessous de la timeline, sans bloc ni durée. « 📌 + Note », ou case « Note sur la timeline » dans EDIT. En JSON : `"mark": true`.
- **FIN OK** : à la fin prévue d'un top (bouton visible 1 min avant), le poste désigné confirme que c'est fini ; ça vaut standby pour la suite. En mode Chef, les manquants s'affichent pendant l'attente.
- **Chrono « En cours depuis »** sur tous les postes, avec la durée depuis le début du show.
- **Temps des tops à la seconde** : dans EDIT, heure HH:MM:SS et durée en minutes + secondes. En JSON, `"time": "20:25:30"` est accepté.
- **Temps mort** : quand il n'y a rien entre la fin d'un top (heure + durée) et le début du suivant, un bloc hachuré l'indique sur la timeline et dans la liste ; les postes voient « Temps mort depuis… » une fois les FIN OK donnés.
- **Couleurs** : chaque top et chaque note a la sienne (EDIT, ou fenêtre de la note) ; le texte passe en noir ou en blanc pour rester lisible.
- **Clignotement des notes** (Chef et télécommande) : l'étiquette clignote lentement à T-60, vite de T-10 jusqu'à 8 s après son départ.
- **Tous les temps en hh:mm:ss** ; dans la liste, prévu / réel / décompte sont à gauche du titre.
- **Qui donne le FIN OK** (menu « FIN : … » sur chaque top, ou EDIT). *Auto / Chef* : pas de FIN OK demandé, le suivant s'enchaîne en AUTO ou attend le Chef. *Un poste* : lui seul voit FIN OK (son STANDBY sur le top suivant en fait office, sans jamais avancer l'heure) ; s'il l'a donné, le top suivant part tout seul à l'heure ; sinon le suivant s'arrête à T-10 et c'est lui qui donne le GO (ou le poste à qui ce GO est confié). Deux tops à la même seconde partagent leur FIN OK. Pareil sur une **note** 📌 : le FIN OK se demande dès qu'elle est partie, et commande ce qui vient juste après elle. Sur un top **sans temps**, il prévient seulement le Chef : ce top ne commande jamais le reste du show.
- **Enchaînement ⚡** (même menu « GO : … », choix « après FIN OK », ou « Dès la fin du top d'avant » dans EDIT) : quand le FIN OK du top en cours est donné, sans attendre l'heure : T-10 puis le top part, sans standby ni validation ; le temps mort prévu est sauté et la suite se recale. Sans FIN OK à T-10, il l'attend (le Chef peut valider la fin en touchant le poste, ou faire GO TOP). Seule la pause le retient : il repart à la reprise. Si le top d'avant a été sauté, il part à son heure.
- **Plusieurs tops à moins de 60 s** (page Chef et télécommande) : ils s'affichent en haut, côte à côte, dans l'ordre de départ ; chacun a son décompte, orange à 60 s, rouge clignotant à T-10. « +n » quand il y en a trop pour l'écran.
- **Double-clic sur la timeline** (ordinateur) : ouvre ce top pour le modifier seul (heure, durée, texte, postes, GO, couleur) ; une note s'ouvre au clic. Show lancé : l'heure d'un top déjà passé ou à T-10 ne change plus, et une nouvelle heure doit laisser au moins 10 s.
- **Tops passés** : ils disparaissent des postes (le GO reste affiché 8 s, 3 s si le suivant est proche). Le Chef les garde dans sa liste.
- **Bouton STANDBY** : tant qu'il n'est pas donné, il clignote en orange à T-2 min et en rouge à T-20 (fixe quand le Chef retient le top à T-10).
