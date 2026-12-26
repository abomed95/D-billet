import { ChevronDown } from 'lucide-react';
import { FAQ } from '../data/faq';

/** Native <details>: keyboard and screen reader support with no JavaScript. */
const FaqList = ({ items = FAQ }) => (
  <div className="surface divide-y divide-border">
    {items.map(({ q, a }) => (
      <details key={q} className="group">
        <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-bold hover:text-primary [&::-webkit-details-marker]:hidden">
          {q.replace(' ?', '\u00a0?')}
          <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <p className="max-w-[68ch] px-5 pb-5 leading-7 text-muted-foreground">{a}</p>
      </details>
    ))}
  </div>
);

export default FaqList;
