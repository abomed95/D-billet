# Design system D-BILLET

Source unique : `frontend/src/index.css` (jetons et classes) et
`frontend/tailwind.config.js` (noms Tailwind). On change une valeur la-bas,
jamais dans une page.

## Principes

1. **Une action principale par ecran.** Un seul bouton dore plein a la fois.
2. **Lisible au soleil, sur un telephone d'entree de gamme.** Fond sombre
   (choix de marque), donc contrastes WCAG AA verifies, texte de 16 px dans les champs, cibles de 44 a 48 px.
3. **Rien d'invente.** Pas de temoignage, de statistique, d'horaire ni de logo
   de partenaire qui ne vienne pas de l'API ou de l'exploitant.
4. **Leger.** Pas de bibliotheque d'animation : tout est en CSS. Les photos
   sont peu nombreuses, compressees et servies en 800 px sur telephone.

## Couleurs

| Jeton | Valeur | Usage |
|-------|--------|-------|
| `background` | #050505 | Fond de page |
| `navy` | #0C0C0E | Bandes et pied de page (nom historique, la couleur est noire) |
| `card` / `muted` | #171719 / #202022 | Cartes / champs |
| `primary`, `gold`, `ring` | #D4AF37 | Boutons, liens, focus, logo |
| `primary-foreground` | #0A0A0A | Texte sur l'or : **jamais de blanc sur or** |
| `muted-foreground` | gris clair | Texte secondaire |
| `train` / `ferry` / `event` / `leisure` | #FFD60A / #64D2FF / or / violet | Reperes de service, avec du texte noir dessus |

Le blanc pur est reserve au fond des QR codes (contraste exige par les lecteurs),
au logo Waafi et a la pastille de date des evenements. Les ecrans de verdict du
controle gardent un vert, un rouge et un brun fonces, avec du texte blanc.

## Photos en transparence

`components/Backdrop` pose une photo derriere une section et la fond dans le
noir : `fade="down"` (cartes, bandes), `"side"` (hero, en-tetes de page) ou
`"card"` (photo sur le haut d'une carte seulement).

| Fichier (`public/photos`) | Sujet | Source (licence Unsplash) |
|---|---|---|
| `event` | Concert | photo-1470229722913-7c0e2dbbafd3 |
| `train` | Train de voyageurs | photo-1442570468985-f63ed5de9086 |
| `ferry` | Mer au couchant | photo-1439405326854-014607f694d7 |
| `leisure` | Coucher de soleil entre amis | photo-1464207687429-7505649dae38 |
| `organizer` | Public d'une conference | photo-1540575467063-178a50c2df87 |

Ce sont des photos d'ambiance : **ni le ferry, ni le train de Djibouti**. Ne pas
les legender comme tels. Pour les remplacer, garder le nom et deux largeurs :
`-1600.jpg` (moins de 130 ko) et `-800.jpg` (moins de 45 ko). Pas de WebP : iOS 12
est encore cible. Changer aussi `CACHE_VERSION` du service worker.

## Typographie

**Manrope** variable, sous-ensemble latin, hebergee sur place (un seul fichier
woff2 dans `public/fonts`, licence OFL jointe), prechargee, avec repli systeme.
`.font-mono` ne change pas de famille : elle active les chiffres tabulaires.

Echelle : `.title-1`, `.title-2`, `.title-3`, `.lead`, `.amount` (montants).

## Composants CSS

| Classe | Role |
|--------|------|
| `.container-page`, `.section` | Largeur et rythme vertical |
| `.surface`, `.surface-inset`, `.surface-navy`, `.panel` | Cartes |
| `.btn` + `.btn-primary`, `.btn-secondary`, `.btn-gold`, `.btn-ghost-navy` | Boutons |
| `.field`, `.field-label`, `.field-error`, `.field-hint` | Formulaires |
| `.chip` (`aria-pressed`) | Dates, categories |
| `.badge-*`, `.notice-*` | Etats et messages |
| `.perforation` | Bord de billet |
| `.reveal`, `.lift` | Animations, coupees par `prefers-reduced-motion` |

`.glass` n'est plus floue : elle ne sert qu'aux barres, sur fond de carte.

## Composants React

- `components/brand/Logo` : logo.
- `components/booking/*` : le parcours commun train et ferry. Etapes, dates,
  voyageurs, paiement, confirmation.
- `components/booking/PaymentUncertain` : remplace le bouton de paiement quand
  Waafi n'a pas repondu. **Ne jamais reafficher « Payer » directement dans ce
  cas** : le client pourrait etre debite deux fois.
- `layouts/ConsoleLayout` : cadre commun des espaces admin et organisateur.
- `components/{Backdrop,PageHeader,EmptyState,FaqList,EventCard,TicketRow}`.

## Regles de redaction

- Vouvoiement, phrases courtes, verbes d'action (« Reserver », « Payer »).
- Montants par `lib/format.js` : `1 100 DJF`, espace insecable, sans decimales.
- Dates en heure de Djibouti, par `lib/format.js`.
- Un message d'erreur dit ce qui s'est passe **et** quoi faire.
