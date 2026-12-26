import { Facebook, Instagram, Mail, MapPin, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import Logo from './brand/Logo';
import { CONTACT, SOCIAL } from '../lib/contact';

const COLUMNS = [
  { title: 'Services', links: [['/events', 'Événements'], ['/train', 'Train'], ['/ferry', 'Ferry'], ['/events?category=loisirs', 'Loisirs']] },
  { title: 'Entreprise', links: [['/a-propos', 'À propos'], ['/organisateurs', 'Organisateurs'], ['/organisateurs#demande', 'Devenir partenaire']] },
  { title: 'Assistance', links: [['/aide', "Centre d'aide"], ['/my-tickets', 'Mes billets'], ['/aide#contact', 'Nous contacter']] },
  { title: 'Légal', links: [['/legal/mentions', 'Mentions légales'], ['/terms', "Conditions d'utilisation"], ['/legal/cgv', 'Conditions de vente'], ['/legal/refund', 'Remboursement'], ['/legal/privacy', 'Confidentialité']] },
];
const SOCIAL_ICONS = { Facebook, Instagram };

const Footer = ({ className = '' }) => (
  <footer className={`bg-navy text-white ${className}`}>
    <div className="container-page grid gap-10 py-14 lg:grid-cols-[1.3fr_2.7fr]">
      <div>
        <Link to="/" aria-label="D-BILLET, accueil"><Logo /></Link>
        <p lang="en" className="mt-4 font-semibold text-gold">Every Journey. Every Experience. One Ticket.</p>
        <address className="mt-5 space-y-1 text-[15px] not-italic text-white/80">
          <a href={CONTACT.phoneHref} className="flex min-h-[44px] items-center gap-2.5 hover:text-white"><Phone size={17} aria-hidden="true" /> {CONTACT.phone}</a>
          <a href={CONTACT.emailHref} className="flex min-h-[44px] items-center gap-2.5 hover:text-white"><Mail size={17} aria-hidden="true" /> {CONTACT.email}</a>
          <p className="flex min-h-[44px] items-center gap-2.5"><MapPin size={17} aria-hidden="true" className="shrink-0" /> {CONTACT.city}</p>
        </address>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4">
        {COLUMNS.map(({ title, links }) => (
          <nav key={title} aria-label={title}>
            <h2 className="text-sm font-bold text-gold">{title}</h2>
            <ul className="mt-2">
              {links.map(([to, label]) => (
                <li key={label}><Link to={to} className="flex min-h-[44px] items-center text-[15px] text-white/80 hover:text-white">{label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </div>
    <div className="border-t border-white/15">
      <div className="container-page flex flex-col items-center justify-between gap-3 py-5 text-sm text-white/70 sm:flex-row">
        <p>© {new Date().getFullYear()} D-BILLET, un service d'AMD Digital.</p>
        <div className="flex gap-1">
          {SOCIAL.map(({ name, url }) => {
            const Icon = SOCIAL_ICONS[name];
            return (
              <a key={name} href={url} target="_blank" rel="noopener noreferrer" aria-label={`D-BILLET sur ${name} (nouvel onglet)`} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-white/10 hover:text-white">
                <Icon size={20} aria-hidden="true" />
              </a>
            );
          })}
        </div>
      </div>
    </div>
  </footer>
);

export default Footer;
