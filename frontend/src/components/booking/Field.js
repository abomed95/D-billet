import { useId } from 'react';

/** Label, input and message wired together for screen readers. */
const Field = ({ label, hint, error, className = '', ...input }) => {
  const id = useId();
  const messageId = `${id}-msg`;
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">{label}</label>
      <input
        id={id}
        className="field"
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        {...input}
      />
      {error ? <p id={messageId} className="field-error">{error}</p> : hint ? <p id={messageId} className="field-hint">{hint}</p> : null}
    </div>
  );
};

export default Field;
