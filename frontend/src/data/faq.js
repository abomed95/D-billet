// Shown on the home page and /aide, and published as FAQPage structured data:
// every answer must stay true of what the platform does today.
export const FAQ = [
  {
    q: 'Comment acheter un billet ?',
    a: "Choisissez un événement, un train ou une traversée, puis indiquez les voyageurs ou le nombre de places. Vérifiez le récapitulatif et payez : votre billet avec QR code s'affiche dès que le paiement est confirmé.",
  },
  {
    q: 'Quels paiements sont acceptés ?',
    a: "Le paiement se fait avec Waafi, depuis votre téléphone. D-Money et CAC Bank ne sont pas encore actifs sur D-BILLET. Le prix total est toujours affiché avant de payer.",
  },
  {
    q: 'Comment recevoir mon QR code ?',
    a: "Il s'affiche après le paiement et reste dans « Mes billets ». Une fois la page ouverte, il est aussi gardé sur votre téléphone pour s'afficher sans réseau. Vous pouvez télécharger le billet en PDF ou le partager sur WhatsApp.",
  },
  {
    q: 'Comment annuler une réservation ?',
    a: "L'annulation ne se fait pas encore en ligne. Contactez l'assistance avec la référence du billet : la réponse dépend des règles de l'organisateur ou du transporteur.",
  },
  {
    q: 'Comment réserver un train ?',
    a: "La page Train indique si la vente est ouverte. Quand elle l'est, choisissez une date : le sens du trajet entre Nagad, Holl-Holl et Ali Sabieh, ou vers Dire Dawa, l'heure et le prix s'affichent. Ajoutez les voyageurs avec leur pièce d'identité, puis payez.",
  },
  {
    q: 'Comment réserver un ferry ?',
    a: "Ouvrez la page Ferry, choisissez Tadjoura ou Obock puis une date de traversée. Ajoutez les voyageurs et, si besoin, un véhicule. La gratuité des enfants est calculée à partir de leur âge.",
  },
  {
    q: 'Comment devenir organisateur ?',
    a: "Envoyez le formulaire de la page Organisateurs. Notre équipe vous rappelle, puis ouvre votre espace pour publier l'événement, suivre les ventes et contrôler les billets.",
  },
  {
    q: "Comment contacter l'assistance ?",
    a: 'Par téléphone ou WhatsApp au +253 77 69 48 12, ou par e-mail à contact@d-billet.com.',
  },
];

export const faqStructuredData = (items = FAQ) => ({
  '@type': 'FAQPage',
  mainEntity: items.map(({ q, a }) => ({
    '@type': 'Question',
    name: q,
    acceptedAnswer: { '@type': 'Answer', text: a },
  })),
});
