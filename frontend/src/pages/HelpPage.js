import { Link } from 'react-router-dom';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import FaqList from '../components/FaqList';
import LegalLinks from '../components/LegalLinks';
import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import { faqStructuredData } from '../data/faq';
import { CONTACT } from '../lib/contact';

const CHANNELS = [
  { icon: MessageCircle, label: 'WhatsApp', value: CONTACT.phone, href: CONTACT.whatsapp, external: true },
  { icon: Phone, label: 'Téléphone', value: CONTACT.phone, href: CONTACT.phoneHref },
  { icon: Mail, label: 'E-mail', value: CONTACT.email, href: CONTACT.emailHref },
];

const HelpPage = () => (
  <>
    <Seo title="Aide et questions fréquentes" description="Acheter un billet, payer avec Waafi, retrouver son QR code, annuler une réservation : les réponses D-BILLET et les contacts de l'assistance." path="/aide" structuredData={{ '@context': 'https://schema.org', ...faqStructuredData() }} />
    <PageHeader title="Comment pouvons-nous vous aider ?">Les réponses aux questions courantes, et une équipe joignable à Djibouti.</PageHeader>
    <div className="container-page section max-w-4xl">
      <h2 className="title-2 mb-6">Questions fréquentes</h2>
      <FaqList />
      <section id="contact" className="scroll-mt-24 pt-14" aria-labelledby="contact-title">
        <h2 id="contact-title" className="title-2">Contacter l'assistance</h2>
        <p className="mt-2 leading-7 text-muted-foreground">Pour un billet ou un paiement, préparez sa référence : elle figure sur le billet et dans <Link to="/compte" className="link">votre compte</Link>.</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {CHANNELS.map(({ icon: Icon, label, value, href, external }) => (
            <li key={label}>
              <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="surface lift block p-5">
                <Icon size={24} aria-hidden="true" className="text-primary" />
                <span className="mt-3 block font-bold">{label}</span>
                <span className="block break-words text-[15px] text-muted-foreground">{value}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section className="pt-12 md:hidden" aria-labelledby="legal-title">
        <h2 id="legal-title" className="title-3 mb-2">Informations légales</h2>
        <div className="surface px-5 py-1"><LegalLinks /></div>
      </section>
    </div>
  </>
);

export default HelpPage;
