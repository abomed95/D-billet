# Design system D-BILLET

Source unique : `frontend/src/index.css` (jetons et classes) et
`frontend/tailwind.config.js` (noms Tailwind). On change une valeur la-bas,
jamais dans une page.

## Principes

1. **Une action principale par ecran.** Un seul bouton bleu plein a la fois.
2. **Lisible au soleil, sur un telephone d'entree de gamme.** Fond clair,
   contrastes WCAG AA, texte de 16 px dans les champs, cibles de 44 a 48 px.
3. **Rien d'invente.** Pas de temoignage, de statistique, d'horaire ni de logo
   de partenaire qui ne vienne pas de l'API ou de l'exploitant.
4. **Leger.** Pas de bibliotheque d'animation : tout est en CSS. Les visuels
   sont des SVG originaux, pas des photos.

## Couleurs

| Jeton | Valeur | Usage |
|-------|--------|-------|
| `navy` | #101B35 | Texte, hero, pied de page, billet |
| `primary` | #1746A2 | Boutons, liens |
| `ring` | #2864D8 | Contour de focus |
| `background` | #F5F7FA | Fond de page |
| `muted-foreground` | gris ardoise fonce | Texte secondaire (6,4:1 sur blanc) |
| `gold` | #D6B56D | Accent, **uniquement sur navy** (illisible sur blanc) |
| `train` / `ferry` / `event` / `leisure` | laterite / golfe / bleu / violet | Reperes de service, 5:1 minimum sur blanc |

Ecart assume avec la charte demandee : #64748B est assombri pour le texte
secondaire, car il passe tout juste le seuil AA et devient difficile a lire en
plein soleil.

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

`.glass` n'est plus floue : elle ne sert qu'aux barres, sur fond blanc.

## Composants React

- `components/brand/Logo` : logo (variante claire ou sur navy).
- `components/booking/*` : le parcours commun train et ferry. Etapes, dates,
  voyageurs, paiement, confirmation.
- `components/booking/PaymentUncertain` : remplace le bouton de paiement quand
  Waafi n'a pas repondu. **Ne jamais reafficher « Payer » directement dans ce
  cas** : le client pourrait etre debite deux fois.
- `layouts/ConsoleLayout` : cadre commun des espaces admin et organisateur.
- `components/{PageHeader,EmptyState,FaqList,EventCard,TicketRow}`.

## Regles de redaction

- Vouvoiement, phrases courtes, verbes d'action (« Reserver », « Payer »).
- Montants par `lib/format.js` : `1 100 DJF`, espace insecable, sans decimales.
- Dates en heure de Djibouti, par `lib/format.js`.
- Un message d'erreur dit ce qui s'est passe **et** quoi faire.
