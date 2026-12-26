import { Check } from 'lucide-react';

/** Booking progress. The current step is announced, and read out on mobile. */
const Steps = ({ steps, current }) => (
  <nav aria-label="Étapes de la réservation">
    <ol className="flex items-center gap-2">
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={label}
            aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-2 ${index < steps.length - 1 ? 'flex-1' : ''}`}
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                done ? 'bg-success text-primary-foreground' : active ? 'bg-primary text-primary-foreground' : 'border border-input bg-card text-muted-foreground'
              }`}
            >
              {done ? <Check size={16} aria-label="Terminé" /> : index + 1}
            </span>
            <span className={`text-sm font-semibold ${active ? '' : 'hidden text-muted-foreground sm:inline'}`}>{label}</span>
            {index < steps.length - 1 && <span aria-hidden="true" className={`h-0.5 flex-1 ${done ? 'bg-success' : 'bg-border'}`} />}
          </li>
        );
      })}
    </ol>
  </nav>
);

export default Steps;
