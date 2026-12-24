import { Loader2 } from 'lucide-react';

/** Full screen while the payment runs: leaving now is what loses tickets. */
const Waiting = ({ paying }) => (
  <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-6" role="alertdialog" aria-modal="true" aria-labelledby="waiting-title" data-testid="payment-waiting">
    <div className="w-full max-w-sm rounded-2xl bg-card p-8 text-center">
      <Loader2 size={40} aria-hidden="true" className="mx-auto animate-spin text-primary" />
      <h2 id="waiting-title" className="title-3 mt-5">{paying ? 'Confirmez sur votre téléphone' : 'Réservation en cours'}</h2>
      <p className="mt-2 leading-7 text-muted-foreground">
        {paying
          ? 'Waafi vous demande de valider le paiement. Gardez cette page ouverte : elle avance toute seule.'
          : 'Nous enregistrons vos billets.'}
      </p>
    </div>
  </div>
);

export default Waiting;
