import { useState } from 'react';
import { Tag, X } from 'lucide-react';

/** `onApply(code)` resolves when accepted, or rejects with a readable error. */
const PromoField = ({ applied, onApply, onClear }) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const apply = async () => {
    if (!code.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onApply(code.trim().toUpperCase());
      setCode('');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  if (applied) {
    return (
      <p className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl bg-success/10 px-4 text-sm font-semibold text-success">
        <span className="flex items-center gap-2"><Tag size={16} aria-hidden="true" /> Code {applied} appliqué</span>
        {onClear && (
          <button type="button" onClick={onClear} className="-mr-2 flex h-11 w-11 items-center justify-center" aria-label="Retirer le code promo"><X size={18} /></button>
        )}
      </p>
    );
  }
  return (
    <div>
      <label htmlFor="promo-code" className="field-label">Code promo (facultatif)</label>
      <div className="flex gap-2">
        <input
          id="promo-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              apply();
            }
          }}
          className="field uppercase"
          autoCapitalize="characters"
          autoComplete="off"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'promo-error' : undefined}
          data-testid="promo-input"
        />
        <button type="button" onClick={apply} disabled={busy || !code.trim()} className="btn btn-secondary">{busy ? 'Vérification…' : 'Appliquer'}</button>
      </div>
      {error && <p id="promo-error" className="field-error">{error}</p>}
    </div>
  );
};

export default PromoField;
