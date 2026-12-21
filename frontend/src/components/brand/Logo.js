/**
 * The mark is the corner of a QR code: two finder squares and two modules.
 * `currentColor` lets each surface choose; the holes stay transparent.
 */
export const LogoMark = ({ className = 'h-8 w-8' }) => (
  <svg viewBox="28 16 200 224" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M36 24h92v92H36zM68 56v28h28V56zM128 140h92v92h-92zM160 172v28h28v-28zM152 60h28v28h-28zM76 168h28v28H76z"
    />
  </svg>
);

const Logo = ({ onNavy = false, className = '' }) => (
  <span className={`inline-flex items-center gap-2.5 ${className}`}>
    <LogoMark className={`h-8 w-8 ${onNavy ? 'text-gold' : 'text-primary'}`} />
    <span className={`text-xl font-extrabold tracking-[-0.03em] ${onNavy ? 'text-white' : 'text-navy'}`}>
      D-BILLET
    </span>
  </span>
);

export default Logo;
