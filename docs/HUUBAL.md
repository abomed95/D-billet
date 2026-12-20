# D-BILLET - Paiement Huubal (phase 1 : backend)

> Integration du paiement **Huubal** (page de paiement hebergee, D-Money et
> Waafi choisis par le client sur la page Huubal) a cote de WaafiPay.
> Cette phase ne touche **que le backend**. Le frontend est la phase 2.
>
> Environnement vise : **staging Huubal** (`https://api.staging.huubal.com`),
> ou D-Money et Waafi sont simules. La production Huubal n'est pas ouverte.
> Aucune cle reelle n'est utilisee, aucun secret n'est dans le depot.

---

## 1. Ce qui a ete ajoute

| Fichier | Role |
|---------|------|
| `backend/config.py` | Variables `HUUBAL_*` (voir section 2) |
| `backend/services/huubal.py` | Client Huubal : jeton OAuth (mis en cache, renouvele 60 s avant expiration), creation de session de paiement, relecture d'un paiement, annulation, verification des signatures webhook et retour |
| `backend/services/payments.py` | `select_payment_provider`, `start_huubal_payment`, `resolve_huubal_payment`, `handle_huubal_event`, `resolve_payment` |
| `backend/routes/payments.py` | `GET /api/payments/huubal/return/{ref}`, `POST /api/payments/huubal/webhook`, `POST /api/payments/verify`, `huubal` dans `/api/payments/config` |
| `backend/routes/cart.py`, `backend/routes/transport.py` | `payment_method = "huubal"` pour evenements, train et ferry |
| `backend/tests/test_huubal.py` | 25 tests, reseau entierement mocke |

WaafiPay n'est pas modifie : meme comportement, memes tests (8/8).

## 2. Configuration (variables d'environnement)

Voir `backend/env.production.example`.

| Variable | Contenu |
|----------|---------|
| `HUUBAL_BASE_URL` | `https://api.staging.huubal.com` (defaut) |
| `HUUBAL_CLIENT_ID` | `hc_...` (portail Huubal, Developpeurs, Identifiants API) |
| `HUUBAL_CLIENT_SECRET` | `hcs_...` (montre une seule fois) |
| `HUUBAL_WEBHOOK_SECRET` | `whsec_...` (montre a la creation du webhook) |
| `HUUBAL_RETURN_SECRET` | facultatif : `hrs_...`, lu par l'API si vide |
| `HUUBAL_TIMEOUT` | delai des appels, 10 s par defaut |

Huubal est **desactive** tant que `HUUBAL_CLIENT_ID` et `HUUBAL_CLIENT_SECRET`
sont vides.

Sur Cloud Run, ranger `HUUBAL_CLIENT_SECRET` et `HUUBAL_WEBHOOK_SECRET` dans
Secret Manager, comme les cles WaafiPay (`DEPLOY-GCP.md`). Rien n'a ete deploye.

## 3. Parametrage a faire dans le portail Huubal

1. Creer l'identifiant API (Developpeurs, Identifiants API) avec les droits
   `payment:write` et `payment:read`.
2. Declarer le **nom d'hote** de D-Billet comme domaine de retour (nom d'hote
   seul, sans `https://` ; `localhost` est refuse en staging, utiliser un
   tunnel https public pour un test local).
3. Creer un webhook vers `<APP_URL>/api/payments/huubal/webhook`
   (https public, port 443) et recopier son secret `whsec_...`.

## 4. Fonctionnement

```
Client --(checkout, payment_method=huubal)--> D-Billet
   D-Billet reserve les places (billets "pending"), cree la session Huubal,
   enregistre le paiement ("pending") et renvoie payment_url
Client --> page Huubal (choix D-Money / Waafi, paiement)
Huubal --(webhook signe)--> D-Billet : signal
   D-Billet RELIT le paiement via l'API Huubal, puis seulement :
     CAPTURED                -> billets "valid", panier vide, promo comptee
     CANCELLED / EXPIRED     -> places rendues
     FAILED non rejouable    -> places rendues
     FAILED rejouable        -> reste "pending" (le client peut reessayer)
Client <-- retour sur /api/payments/huubal/return/{ref} -> page de resultat
```

Regles de securite appliquees :

- **Le retour du client ne confirme jamais un paiement.** Seule la relecture
  du paiement par l'API (declenchee par le webhook, le retour ou la
  verification manuelle) fait foi.
- Le webhook est verifie sur le **corps brut** (HMAC-SHA256 de
  `t + "." + corps`, tolerance 300 s, comparaison a temps constant), accepte
  aussi `X-Huubal-Signature-Previous` pendant la rotation du secret.
- Dedoublonnage sur `X-Huubal-Delivery` (collection `webhook_deliveries`).
- Si Huubal ne peut pas etre relu, le webhook repond **503** pour que Huubal
  reessaie (30 s, 1, 2, 4, 8 min).
- Un paiement capture dont le montant ou la reference de commande ne
  correspond pas a la commande **n'est pas livre** (erreur dans le journal).
- Montants en **entiers DJF**. La reference de commande (`DBILLET-...`) sert
  aussi de cle d'idempotence : un nouvel essai ne cree jamais une seconde
  session payable.
- Le lien d'annulation n'annule un paiement non paye que si la signature du
  retour est valide.

## 4 bis. Procedure de test

```bash
pytest backend/tests/test_huubal.py backend/tests/test_waafipay.py -v
```

Test manuel sur le staging (necessite un compte marchand Huubal, un
identifiant API, et une URL publique https pour le webhook) :

1. Renseigner les variables `HUUBAL_*` du backend de test.
2. Choisir `huubal` au paiement : un montant dont le reste modulo 1000 vaut
   666 (ex. 1 666) echoue avec `insufficient_funds` ; tout autre montant est
   capture (regle du bac a sable Huubal).
3. Verifier : billets `valid` apres capture, places rendues apres echec,
   rien de livre si le webhook est rejoue ou falsifie.

## 5. Limites et points a confirmer

1. **Champs de `PaymentIntent`** : le contrat OpenAPI lu ne detaille pas tous
   les champs de `GET /payment-svc/payments/{id}`. Le code lit `status`,
   `retryable`, `amountFdj`, `orderReference`, `providerRef` et n'applique la
   verification montant/reference que si le champ est present. A confirmer
   sur une reponse reelle du staging.
2. **Pas de relance automatique** : un paiement "pending" dont le webhook ne
   serait jamais arrive reste en attente jusqu'a une verification (retour du
   client ou page de resultat). L'expiration Huubal (30 min) emet
   `payment.expired`, qui rend les places. Une tache de rattrapage reste a
   faire (meme manque que pour WaafiPay).
3. **Remboursements** (`refund.*`) et **litiges** (`dispute.*`) : evenements
   journalises seulement, non traites.
4. Un total de **0 DJF** (promo a 100 %) est refuse par Huubal (montant minimum
   1) : la reservation est annulee et le client recoit une erreur 502.
5. Limite Huubal : 20 requetes par minute et par identifiant. Le jeton est mis
   en cache pour economiser ces appels.
6. Plafonds KYC du compte marchand : un paiement au-dela du palier est refuse
   (422) ; a verifier avant le lancement.
7. Ne pas confondre : cette phase ne declare **aucun** moyen de paiement dans
   l'interface. Tant que la phase 2 n'est pas faite, `huubal` n'est
   selectionnable que par appel direct a l'API.

## 6. Phase 2 (frontend)

Fait dans la meme branche :

- `frontend/src/lib/payments.js` : lit `GET /api/payments/config` (une seule
  requete par chargement de page) et adapte la liste des moyens de paiement.
  Si Huubal est inactif, ou si la configuration est injoignable, les pages
  gardent exactement leur comportement actuel (WaafiPay).
- `CheckoutPage.js`, `TrainBookingPage.js`, `FerryBookingPage.js` : « Huubal »
  (D-Money ou Waafi, au choix sur la page Huubal) apparait quand il est actif.
  Pas de saisie de numero Waafi pour Huubal. Si Huubal est la seule passerelle
  active, il est preselectionne, et WaafiPay et D-Money (propose via Huubal)
  sont masques, car le backend refuse un moyen non actif.
- `PaymentResultPage.js` : appelle `POST /api/payments/verify` et n'affiche plus
  « WaafiPay » en dur.
- Pas de logo Huubal ajoute (budget d'images) : une icone du lot `lucide-react`
  sert de repere. A remplacer si vous fournissez le logo officiel optimise.
- Poids : `main.js` 179,8 ko gzip (178,9 ko avant), sous le budget de 200 ko.
- Tests : `frontend/src/lib/payments.test.js` (6 tests, `CI=true npx craco test
  --watchAll=false`).

Non verifie : un parcours complet dans un navigateur contre le staging Huubal
(il faut le compte marchand, l'identifiant API et une URL publique https).
Textes ajoutes en dur en francais, comme le reste de l'application (pas
d'i18n, point 6 de la section 7 du CLAUDE.md).
