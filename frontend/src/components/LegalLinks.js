import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

const LINKS = [
  ['/terms', "Conditions d'utilisation"],
  ['/legal/cgv', 'Conditions de vente'],
  ['/legal/refund', 'Remboursement'],
  ['/legal/privacy', 'Confidentialité'],
  ['/legal/mentions', 'Mentions légales'],
];

/** Phones only show the footer on the home page: keep these within reach. */
const LegalLinks = ({ before = [] }) => (
  <ul className="divide-y divide-border">
    {[...before, ...LINKS].map(([to, label]) => (
      <li key={to}>
        <Link to={to} className="flex min-h-[48px] items-center justify-between gap-3 font-semibold hover:text-primary">
          {label} <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </Link>
      </li>
    ))}
  </ul>
);

export default LegalLinks;
