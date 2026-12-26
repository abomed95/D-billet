# CLAUDE.md - Contexte et conventions du projet D-BILLET

Fichier de reference pour toute session de travail sur ce depot.
Audit detaille de l'existant : [`docs/AUDIT.md`](docs/AUDIT.md). Refonte de decembre
2026, resultats et problemes ouverts : [`docs/AUDIT-2026-12.md`](docs/AUDIT-2026-12.md).
Design : [`docs/DESIGN-SYSTEM.md`](docs/DESIGN-SYSTEM.md).

---

## 1. Le produit

**D-BILLET** (d-billet.com) est la plateforme de billetterie numerique de
Djibouti, portee par **ENTREPRISE AMD DIGITAL**.

Quatre services :

1. **Billetterie d'evenements**
2. **Train** - ligne Nagad - Holl-Holl - Ali-Sabieh, et aller simple vers Dire-Dawa
3. **Ferry** - traversees vers Obock
4. **Bus** Djibouti - Ali-Sabieh - *module a venir, absent du code aujourd'hui*

L'application est une **PWA** et le reste : installable, utilisable hors ligne,
publiee plus tard sur le Play Store via une TWA (Trusted Web Activity).

Contact : +253 77 69 48 12 - contact@d-billet.com

---

## 2. Contraintes terrain

Ces contraintes priment sur toute preference technique.

| Contrainte | Consequence concrete |
|------------|----------------------|
| Android d'entree de gamme, 3G/4G instable, donnees cheres | Application legere. Peu de JavaScript, images optimisees, chargement differe. Budget : **JS initial < ~200 ko gzip** - **respecte** depuis la refonte de decembre 2026 : **140 ko**. Lighthouse mobile 89 a 96/100. |
| Controle des billets sans reseau (train, ferry) | Le billet **et sa verification** doivent fonctionner hors ligne : QR signe, verification par cle publique, manifeste embarque |
| Langue | **Francais** par defaut. Prevoir somali, afar et arabe (**RTL**). Aucun texte en dur : passer par des cles de traduction |
| Monnaie | **Franc djiboutien (DJF), sans decimales** : montants stockes en **entiers**, jamais en flottant |
| Fuseau horaire | **Africa/Djibouti (UTC+3)**. Stocker en **UTC**, afficher en heure locale |
| Telephone | Format **+253** |
| Donnees personnelles | Collecter le **minimum** necessaire a l'emission du billet (nom, telephone) |

---

## 3. Stack en place

| Couche | Technologie |
|--------|-------------|
| Frontend | React 19, Create React App + craco, TailwindCSS, Radix UI, react-router-dom v7 |
| Pre-rendu SEO | react-snap (postbuild) + `frontend/scripts/generate-prerender-data.js` |
| Backend | FastAPI 0.110, uvicorn, Python 3.11 |
| Base de donnees | **MongoDB** (motor), repli JSON local via `backend/localdb.py` |
| Auth | JWT maison (python-jose), bcrypt (passlib), Google OAuth ; jeton staff separe (24 h) |
| Billets | `qrcode` + `reportlab` (PDF) |
| Paiement | WaafiPay (page hebergee et debit direct). D-Money et CAC Bank : non operationnels, jamais affiches ni acceptes en production |
| Hebergement | DigitalOcean (Nginx + systemd) **et** Google Cloud Run (conteneur unique) |

Arborescence : `backend/` (API), `frontend/` (PWA), `deploy/` (DigitalOcean et
GCP), `docs/`. **Ne pas deplacer cette arborescence** sans accord explicite.

---

## 4. Regles de travail

1. **Auditer avant de modifier.** Pas de reecriture, pas de changement de
   framework, pas de deplacement de l'arborescence sans accord.
2. **Travailler phase par phase.** A la fin de chaque phase : resume, liste des
   fichiers modifies, procedure de test, puis **s'arreter et attendre
   validation**.
3. **Aucun secret dans le code.** Toute configuration passe par des variables
   d'environnement, documentees dans un fichier d'exemple.
4. **Commits petits et explicites**, un sujet par commit.
5. **Tests obligatoires** sur la logique critique : reservation,
   anti-double-vente, paiement (avec mocks), generation et verification des QR.
6. **Demander plutot qu'inventer**, surtout pour les API des operateurs et des
   moyens de paiement.
7. **Ne rien deployer**, ne creer aucune ressource cloud, n'utiliser aucune cle
   reelle.
8. **Pas de dependance lourde** sans justification (poids, maintenance).
9. **Aucune integration reelle de paiement** : uniquement des mocks.

---

## 5. Conventions du depot

### Documentation et commentaires

- Documentation (`README.md`, `DEPLOY*.md`, `docs/`) : **francais sans
  accents**, pour rester coherent avec l'existant.
- Commentaires et docstrings dans le code : **anglais**, comme le code existant.
- Messages d'erreur destines a l'utilisateur : **francais**.

### Backend

- Configuration : **toujours** via `backend/config.py`, jamais `os.environ` en
  dur dans un router.
- Un router par domaine dans `backend/routes/`, la logique dans
  `backend/services/`.
- Dates : `datetime.now(timezone.utc).isoformat()`.
- Identifiants : `str(uuid.uuid4())`, champ `id` (jamais `_id` expose).
- Les reponses excluent toujours `_id` : `{"_id": 0}` dans les projections.
- Montants : entiers (DJF sans decimales).
- `APP_ENV=production` desactive d'office le seed de demo, la route de seed
  publique, la documentation OpenAPI, la connexion par simple telephone
  (`ALLOW_PASSWORDLESS_PHONE_LOGIN`) et les paiements simules
  (`ALLOW_SIMULATED_PAYMENTS`). Aucun des deux derniers ne peut y etre
  reactive par variable d'environnement.
- Un billet n'est `paid` que sur confirmation de la passerelle, jamais sur un
  parametre d'URL de retour. Un paiement sans reponse part dans
  `/admin/payments` (a verifier) ; ne pas proposer de repayer directement.

### Frontend

- Alias `@` vers `frontend/src`.
- URL de l'API : `REACT_APP_BACKEND_URL`, **figee au build**. Changer de domaine
  impose un rebuild, pas seulement un redeploiement.
- `frontend/src/lib/api.js` expose `API_BASE` : c'est le point d'entree a
  privilegier (29 fichiers le contournent encore, voir l'audit section 5.3).
- Design : theme sombre, noir et or (texte noir sur l'or), photos fondues
  par `components/Backdrop`. Police
  **Manrope** auto-hebergee (un fichier woff2, prechargee). Jetons et classes
  dans `frontend/src/index.css`, regles dans `docs/DESIGN-SYSTEM.md`. Pas de
  bibliotheque d'animation, pas de flou d'arriere-plan.
- Ne jamais afficher de temoignage, statistique, horaire ou logo de paiement
  invente : les moyens de paiement viennent de `GET /api/payments/config`.
- Le service worker (`frontend/public/service-worker.js`) est ecrit a la main :
  incrementer `CACHE_VERSION` a chaque changement de strategie.

### Commits

Format `type(scope): sujet` - `feat`, `fix`, `chore`, `docs`, `test`, `refactor`.
Exemple : `fix(cart): make seat decrement atomic`.

---

## 6. Environnements et commandes

```bash
# Backend en developpement (repli JSON local si MongoDB absent)
cd backend && uvicorn main:app --reload --port 8001

# Frontend
cd frontend && npm start

# Tests autonomes (sans serveur)
pytest backend/tests/test_waafipay.py -v

# Tests d'integration (necessitent un serveur et les donnees de demo)
REACT_APP_BACKEND_URL=http://127.0.0.1:8001 pytest backend/tests/ -v
```

Integration continue : `.github/workflows/ci.yml` lance, sur chaque PR et sur
`main`, les tests autonomes (avec un vrai MongoDB pour l'anti-double-vente), le
build du frontend et le controle du budget JS. Elle ne deploie rien. Un nouveau
fichier de tests autonomes doit etre ajoute a sa liste.

Variables d'environnement : voir `backend/env.production.example`,
`frontend/env.production.example` et `deploy/gcp/env.production.example`.

### Deploiement

- Google Cloud Run : `DEPLOY-GCP.md` et `deploy/gcp/deploy-cloudrun.sh`
- DigitalOcean : `DEPLOY.md` et `scripts/deploy-digitalocean.sh`

Ne jamais executer ces scripts sans demande explicite.

---

## 7. Points de vigilance connus

Detail et preuves dans [`docs/AUDIT.md`](docs/AUDIT.md).

1. ~~**Anti-double-vente non garanti**~~ : **corrige.**
   `backend/services/inventory.py` fait la verification et l'increment dans une
   seule mise a jour de document, que MongoDB applique atomiquement. Mesure
   avant/apres sur un vrai MongoDB, 100 reservations simultanees pour 25
   places : **avant, 100 acceptees et compteur a 2** ; apres, 25 acceptees et
   compteur a 25. La liberation des places avait la meme course, corrigee de
   meme. L'element de tableau est adresse par index plutot que par l'operateur
   positionnel `$`, pour que la meme instruction marche aussi sur `localdb`.
2. ~~**QR non signe**~~ : **corrige.** `backend/services/qr.py` signe une
   charge utile compacte en Ed25519 :
   `DB1.<payload>.<signature>`, ou payload =
   `ticket_id|service|reference|place|depart|expiration`. Un appareil de
   controle muni de la seule **cle publique** (`GET /api/scanner/public-key`)
   peut etablir hors ligne qu'un QR vient bien de D-Billet, pour quel trajet et
   jusqu'a quand. Les trois points d'entree de scan refusent une signature
   invalide **sans toucher la base**. Retrocompatible : sans
   `TICKET_SIGNING_KEY`, l'ancien format est emis, et les anciens prefixes
   restent scannables.
   Le controle hors ligne complet est en place, voir le point 4.
3. ~~**Le scan ne decode pas les QR**~~ : **corrige.**
   `frontend/src/lib/qrScanner.js` decode le flux video quatre fois par
   seconde. Il privilegie `BarcodeDetector` (natif sur Chrome Android, zero
   octet ajoute) et retombe sur jsQR importe a la demande (46,4 ko gzip, chunk
   separe) la ou l'API manque, notamment iOS Safari. Verifie en navigateur avec
   une camera factice alimentee par un vrai QR signe : la charge utile qui
   arrive a `/api/scanner/validate` est identique a celle emise.
4. ~~**Aucun stockage hors ligne**~~ : **corrige pour le controle** (phase 3).
   `lib/offlineStore.js` (IndexedDB brut, sans dependance) garde le manifeste du
   trajet et la file des scans ; `lib/qrVerify.js` verifie la signature Ed25519
   sur l'appareil, par WebCrypto quand il l'expose, sinon via `@noble/ed25519`
   (4,2 ko gzip, chunk a part). Trois conditions appliquees hors ligne :
   signature valide, billet present dans le manifeste, pas deja scanne sur cet
   appareil. Les scans partent ensuite vers `POST /api/staff/scans/batch`,
   idempotent sur `scan_id`, qui signale un billet scanne sur **deux appareils**
   differents. Les moteurs de decodage et de verification sont preloades au
   telechargement du manifeste, sans quoi leurs imports dynamiques echoueraient
   hors ligne. Ecran accessible sur `/controle` comme sur `/staff/scanner`.
   Les **billets du client** sont aussi disponibles hors ligne depuis decembre
   2026 : `lib/ticketCache.js`, service worker v6.
   *Ecarts assumes avec la mission* : l'endpoint est sous `/api/staff/...` et
   non `/api/v1/scans/batch`, le projet n'ayant pas de versionnage ; et le role
   `controleur` reste le module `staff` existant, enrichi plutot que renomme.
5. ~~**Icones PWA**~~ : **corrige.** Le manifest utilise desormais quatre vrais
   PNG (`icon-192`, `icon-512`, `icon-maskable-192`, `icon-maskable-512`), le
   contenu de l'icone maskable a ete recentre dans la zone sure de 80 %.
   `dbillet-logo.png` a ete remplace par `dbillet-mark.svg` et `og-image.png`.
6. **Aucun i18n** : textes en dur, aucune preparation RTL.
7. ~~**Pas de code splitting**~~ : **corrige.** Les espaces admin, organisateur
   et scanner sont en `React.lazy`, regroupes par `webpackChunkName` en trois
   chunks (`admin` 22,4 ko, `organizer` 25 ko, `scanner` 6,8 ko) plutot qu'en
   une vingtaine de petits fichiers : sur 3G la latence coute plus que les
   octets. `main.js` passe de 235,6 a **178,9 ko**. Les pages publiques restent
   en import statique, car react-snap les pre-rend.
   Un chunk differe n'est demande que si la route est atteinte : sur `/admin`,
   `ProtectedRoute` redirige avant, donc un visiteur non autorise ne telecharge
   rien.
8. ~~**818 ko d'images mortes**~~ : **corrige.** `dbilleh-*` supprimes, et les
   logos de paiement redimensionnes de 1024 px a 192 px (ils sont affiches en
   24-32 px) : le dossier `images/` passe de **1,1 Mo a 172 ko**. Pas de
   conversion en WebP : `browserslist` cible encore Safari 12 et iOS 12, qui ne
   le lisent pas.
9. ~~**Pas de compression sur le chemin Cloud Run**~~ : **corrige.**
   `backend/compression.py` ajoute un gzip selectif (types compressibles
   uniquement, images et PDF laisses intacts). Mesure sur le conteneur :
   `main.js` 915 ko -> 236 ko, performance Lighthouse mobile **65/100 avant**
   contre **79-83/100 apres**. Le middleware est enregistre **en premier**
   dans `main.py`, donc le plus interne : place en externe, il voit les
   reponses deja transformees en flux par les `BaseHTTPMiddleware` et son
   `minimum_size` ne s'applique plus.
10. **Erreur d'hydratation React #418 sur toutes les routes - cause
   identifiee, non corrigeable simplement.** Diagnostic du 29/09 en comparant
   le HTML pre-rendu au DOM client, attribut par attribut : l'ecart vient de
   la **serialisation du DOM par react-snap**, pas des donnees.
   react-snap capture `outerHTML`, donc le navigateur normalise les styles
   inline (`background-image:url(...)` devient
   `background-image: url("..."); `, `#ffd600` devient `rgb(255, 214, 0)`) et
   quelques espaces de `class`. React 19 compare ce qu'il veut rendre a
   l'attribut present et conclut a un ecart. L'ordre des attributs SVG change
   aussi, mais cela n'a aucune incidence.
   Consequence : React jette l'arbre pre-rendu et le refait cote client. Le
   pre-rendu garde son interet pour le referencement et le premier affichage,
   mais l'hydratation ne sera jamais reutilisee tant que les pages publiques
   portent des `style` inline, ou tant que react-snap reste le moteur de
   pre-rendu.
   **Ce qui a ete corrige** : `lib/prerenderState.js` seme l'etat initial des
   pages pre-rendues depuis l'instantane que react-snap inline dans le HTML
   (via `window.snapSaveState`). Le premier rendu client affiche donc le vrai
   contenu au lieu d'un ecran de chargement. Mesure sur `/terms` : 35 -> 50
   lignes rendues, sur `/ferry` : 50 -> 65, soit le contenu du pre-rendu au
   bloc `<noscript>` pres.
11. ~~**Temoignages de repli**~~ : **supprimes**, c'etaient de faux avis.
12. ~~**PostHog**~~ : **retire.** Deja bloque par la CSP, et l'enregistrement de
   session contredisait la collecte minimale. Pour mesurer l'audience, preferer
   un outil sans cookie et l'ajouter a la CSP.
13. ~~**L'ecran controleur plantait avant tout affichage**~~ : **corrige.**
   `StaffScannerPage.js` nommait `fetchEvents`, `fetchStats`, `startCamera` et
   `stopCamera` dans des tableaux de dependances **avant** leurs declarations
   `const`. Ces tableaux sont evalues pendant le rendu, donc la variable etait
   encore dans sa zone morte temporelle : `Cannot access 'x' before
   initialization`, page blanche. Verifie sur `main` et sur le build committe :
   le defaut **preexistait a tout ce travail**, l'ecran de scan ne s'affichait
   donc pas. Les effets concernes ont ete deplaces apres les callbacks.
14. **Tests d'integration instables** : ils enchainent les connexions et
   declenchent le limiteur de debit applicatif (429). Echecs preexistants, sans
   rapport avec les modifications recentes.
15. ~~**Camera interdite au scanner**~~ : **corrige.** `Permissions-Policy`
   portait `camera=()` dans `backend/main.py` et dans Nginx. Garder
   `camera=(self)` aux deux endroits : un test le verifie.
16. **Depot public** : ne jamais y decrire une faille non encore corrigee en
   production (documentation, commit, PR). Passer par un canal prive.

17. ~~**Capacite train et ferry**~~ : **corrige.** Un compteur par depart dans
   `db.departures` (`services/inventory.py`), pris en une seule mise a jour
   atomique avant toute ecriture de billet, rendu si le paiement echoue. Aller
   et retour du ferry sont des departs distincts. Le compteur est cree a la
   premiere reservation en comptant les billets existants : **annuler un billet
   train ou ferry par un nouveau code doit aussi appeler `release_departure`**.
   Le train n'a pas de limite par defaut (`train.max_passengers_per_trip`), a
   regler dans l'admin. Reste ouvert : une page de paiement hebergee abandonnee
   garde ses places tant que le paiement est `pending`.
18. **Agents de controle** : un seul ecran, `/controle` (`/scan` y redirige).
   Les agents d'evenement (`db.staff_accounts`) voient leurs evenements, les
   agents de transport (`db.transport_staff`) les departs de leur service
   (`train`, `ferry` ou `both`), d'aujourd'hui a J+7. Un depart est designe par
   la meme cle que son compteur de places (`departure_key`), transmise dans le
   champ `event_id` : scan, manifeste et synchronisation sont donc communs.
   **Regle** : tout point d'entree qui valide un billet exige un compte (agent
   ou admin), voir `test_transport_control.py`. L'identifiant est unique entre
   les deux collections. Session et liste des departs sont gardees sur
   l'appareil pour rouvrir l'ecran sans reseau.
19. **Vehicules du ferry** : stockes a part (`db.ferry_vehicles`), mais lus comme
   des billets par `services/passes.py` (`find_pass`) : meme ecran client, meme
   PDF, meme controle en ligne et hors ligne. Un nouveau code qui cherche un
   billet par identifiant doit passer par `find_pass`, qui rend aussi la
   collection a mettre a jour. Les types et leurs prix se creent dans la console
   ferry (Tarification) ou dans l'admin (Train et ferry), par le meme panneau
   `VehicleTypesPanel` ; un type sans prix n'est pas vendu. Tout calcul de
   recettes doit ajouter les vehicules (`find_vehicles`) et ne compter que les
   statuts `valid` et `used`.

20. **Train** : trajets, heures et tarifs par defaut dans
   `services/train_schedule.py`, releves le 26/12/2026 sur le site de
   l'exploitant (passenger.edrsc.com), tarif djiboutien. **Jours pairs** : Nagad
   vers Dire Dawa ; **jours impairs** : retour vers Nagad ; rien le 1er du mois
   (deux jours impairs de suite apres un 31). L'exploitant convertit depuis le
   birr : ses prix en DJF bougent. Chaque trajet se modifie dans l'admin
   (`settings.train.sections`, `TrainSectionsPanel`) ; les anciens champs
   `train.price` et `train.departure_time` sont ignores. Tous les trajets d'un
   jour partagent le meme compteur de places.
   **Vente fermee par defaut** (decision du 26/12/2026 : pas d'accord avec
   l'exploitant EDR). Seul `train.sales_open`, pose par l'interrupteur de
   l'admin, l'ouvre ; l'ancien `train.active` ne compte pas. Ne pas l'ouvrir
   sans accord. Un depart, train ou ferry, ne se vend plus une fois parti
   (`services/clock.py`, `has_left`).
21. **Pied de page** : sur telephone, seulement sur l'accueil
   (`MainLayout`). Les liens legaux restent accessibles par `LegalLinks`, dans
   `/aide` et `/compte`.

---

## 8. Decisions en attente

1. **MongoDB ou PostgreSQL** ? La mission evoque Cloud SQL PostgreSQL ; le
   projet tourne sur MongoDB. Recommandation : rester sur MongoDB (Atlas GCP).
2. **Conteneur unique Cloud Run ou Firebase Hosting + Cloud Run** ?
   Recommandation : garder le conteneur unique, deja valide.
3. **Module bus** : dans le perimetre ou non ?
4. ~~**Role `controleur`**~~ : tranche, le module `staff` est enrichi sous son
   nom actuel (section 7, points 4 et 18).
