import { formatPrice } from '../../lib/format';

/** lines: [{ label, amount }]. The discount is shown as a negative line. */
const PriceLines = ({ lines, discount = 0, total }) => (
  <dl className="space-y-2.5 text-[15px]">
    {lines.map(({ label, amount }) => (
      <div key={label} className="flex justify-between gap-4">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="amount font-semibold">{amount > 0 ? formatPrice(amount) : 'Gratuit'}</dd>
      </div>
    ))}
    {discount > 0 && (
      <div className="flex justify-between gap-4 text-success">
        <dt>Réduction</dt>
        <dd className="amount font-semibold">−{formatPrice(discount)}</dd>
      </div>
    )}
    <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
      <dt className="font-bold">Total à payer</dt>
      <dd className="amount text-2xl font-extrabold" data-testid="total">{formatPrice(total)}</dd>
    </div>
  </dl>
);

export default PriceLines;
