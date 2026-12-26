import { useState } from 'react';
import axios from 'axios';
import { BarChart3, CheckCircle2, ScanLine, Tag, Users, Wallet } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import Field from '../components/booking/Field';
import { API_BASE } from '../lib/api';
import { apiError } from '../lib/apiError';
import { CONTACT } from '../lib/contact';

// Each line exists today in the organiser space.
const TOOLS = [
  { icon: BarChart3, title: 'Ventes en direct', text: 'Suivez les billets vendus et les entrées contrôlées pendant votre événement.' },
  { icon: Tag, title: 'Codes promo', text: 'Créez des réductions en pourcentage ou en montant, avec un nombre limité.' },
  { icon: ScanLine, title: 'Contrôle au téléphone', text: "Vos agents scannent les QR codes avec leur appareil, même quand le réseau tombe." },
  { icon: Users, title: 'Équipe et participants', text: 'Ouvrez un accès à chaque agent et exportez la liste des participants.' },
  { icon: Wallet, title: 'Finances claires', text: 'Consultez vos recettes, la commission et vos reversements au même endroit.' },
];

const ACTIVITIES = [
  ['concerts', 'Concerts et festivals'], ['cinema', 'Cinéma'], ['football', 'Football et sport'],
  ['conferences', 'Conférences et salons'], ['transport', 'Transport'], ['autre', 'Autre activité'],
];
const EMPTY = { full_name: '', organization: '', phone: '', email: '', activity: 'concerts', message: '', website: '' };

const RequestForm = () => {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [state, setState] = useState('idle'); // idle | sending | sent
  const [failure, setFailure] = useState('');

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    if (form.full_name.trim().length < 3) found.full_name = 'Indiquez votre nom complet.';
    if (form.organization.trim().length < 2) found.organization = 'Indiquez le nom de votre structure.';
    if (form.phone.replace(/\D/g, '').length < 8) found.phone = 'Indiquez un numéro à 8 chiffres au moins.';
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = 'Vérifiez cette adresse e-mail.';
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => document.querySelector('#demande [aria-invalid="true"]')?.focus());
      return;
    }
    setState('sending');
    setFailure('');
    try {
      await axios.post(`${API_BASE}/partners/requests`, { ...form, email: form.email.trim() || null, message: form.message.trim() || null });
      setState('sent');
    } catch (error) {
      setFailure(apiError(error, `La demande n'est pas partie. Réessayez ou appelez le ${CONTACT.phone}.`));
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <div className="surface p-8 text-center" role="status" data-testid="partner-sent">
        <CheckCircle2 size={48} aria-hidden="true" className="mx-auto text-success" />
        <h3 className="title-3 mt-4">Demande envoyée</h3>
        <p className="mt-2 leading-7 text-muted-foreground">Nous vous rappelons au {form.phone}. Pour aller plus vite, écrivez-nous sur WhatsApp.</p>
        <a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="btn btn-secondary mt-5">Ouvrir WhatsApp</a>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="surface space-y-4 p-5 sm:p-7">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom complet" autoComplete="name" value={form.full_name} onChange={set('full_name')} error={errors.full_name} data-testid="partner-name" />
        <Field label="Structure ou marque" autoComplete="organization" value={form.organization} onChange={set('organization')} error={errors.organization} data-testid="partner-organization" />
        <Field label="Téléphone" type="tel" inputMode="tel" autoComplete="tel" placeholder="77 XX XX XX" value={form.phone} onChange={set('phone')} error={errors.phone} data-testid="partner-phone" />
        <Field label="E-mail (facultatif)" type="email" inputMode="email" autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} data-testid="partner-email" />
      </div>
      <label className="block"><span className="field-label">Activité</span>
        <select className="field" value={form.activity} onChange={set('activity')}>{ACTIVITIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      </label>
      <label className="block"><span className="field-label">Votre projet (facultatif)</span>
        <textarea className="field" rows={4} maxLength={2000} placeholder="Date, lieu, nombre de places…" value={form.message} onChange={set('message')} />
      </label>
      {/* Left empty by people; bots fill it in and are ignored by the API. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={set('website')} className="absolute -left-[9999px] h-px w-px" />
      {failure && <p className="notice notice-danger" role="alert">{failure}</p>}
      <button type="submit" disabled={state === 'sending'} className="btn btn-primary w-full" data-testid="partner-submit">{state === 'sending' ? 'Envoi…' : 'Envoyer ma demande'}</button>
      <p className="text-sm leading-6 text-muted-foreground">Vos coordonnées servent uniquement à vous recontacter au sujet de cette demande.</p>
    </form>
  );
};

const OrganisersPage = () => (
  <>
    <Seo title="Organisateurs : vendez vos billets en ligne à Djibouti" description="Publiez votre événement sur D-BILLET : vente en ligne, codes promo, suivi des ventes et contrôle des entrées par QR code. Envoyez votre demande de partenariat." path="/organisateurs" />
    <PageHeader title="Faites grandir vos événements avec D-BILLET." photo="organizer">
      <p>Vendez vos billets en ligne, suivez vos ventes et contrôlez les entrées avec un téléphone.</p>
      <a href="#demande" className="btn btn-gold mt-6">Devenir organisateur</a>
    </PageHeader>
    <div className="container-page section grid items-start gap-12 grid-cols-1 lg:grid-cols-[1fr_1.1fr]">
      <section aria-labelledby="tools">
        <h2 id="tools" className="title-2">Tout ce qu'il faut le jour J</h2>
        <ul className="mt-7 space-y-6">
          {TOOLS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4"><Icon size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" /><div><h3 className="font-bold">{title}</h3><p className="mt-0.5 leading-7 text-muted-foreground">{text}</p></div></li>
          ))}
        </ul>
      </section>
      <section id="demande" className="scroll-mt-24" aria-labelledby="request">
        <h2 id="request" className="title-2">Demande de partenariat</h2>
        <p className="mb-6 mt-2 leading-7 text-muted-foreground">Présentez votre projet. Nous échangeons avec vous, puis nous ouvrons votre espace organisateur.</p>
        <RequestForm />
      </section>
    </div>
  </>
);

export default OrganisersPage;
