import { FlaskConical, Info, ShieldCheck } from 'lucide-react';
import Field from './Field';

/**
 * How the customer will pay, from what the API reports as live. Nothing is
 * listed as "coming soon": a logo here means the method works.
 */
const PaymentFields = ({ config, amount, payerPhone, onPayerPhone, error }) => {
  if (amount <= 0) {
    return (
      <p className="notice notice-success">
        <Info size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
        Rien à payer pour cette commande. Vos billets seront émis dès la confirmation.
      </p>
    );
  }
  if (config.status === 'loading') {
    return <div className="surface-inset h-24 animate-pulse" aria-label="Chargement des moyens de paiement" />;
  }
  if (config.status === 'unavailable') {
    return (
      <p className="notice notice-warning" role="alert">
        <Info size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
        Le paiement en ligne est momentanément indisponible. Aucune réservation ne peut être payée pour l'instant : réessayez un peu plus tard.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {config.status === 'simulated' && (
        <p className="notice notice-warning">
          <FlaskConical size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
          Environnement de test : le paiement est simulé, aucun argent n'est débité.
        </p>
      )}
      <div className="flex items-center gap-4 rounded-xl border-2 border-primary bg-accent p-4">
        <img src="/images/waafi-logo.png" alt="" width="44" height="44" className="h-11 w-11 rounded-lg bg-white object-contain" />
        <div>
          <p className="font-bold">Waafi</p>
          <p className="text-sm text-muted-foreground">
            {config.flow === 'redirect'
              ? 'Vous allez payer sur la page sécurisée de WaafiPay.'
              : 'Vous validez le paiement sur votre téléphone.'}
          </p>
        </div>
      </div>
      {config.flow !== 'redirect' && (
        <Field
          label="Numéro Waafi à débiter"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="77 XX XX XX"
          value={payerPhone}
          onChange={(event) => onPayerPhone(event.target.value)}
          error={error}
          data-testid="payer-phone"
        />
      )}
      <p className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
        <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />
        D-BILLET ne vous demande jamais votre code PIN Waafi. Il se saisit uniquement dans la fenêtre Waafi.
      </p>
    </div>
  );
};

export default PaymentFields;
