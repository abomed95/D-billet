import { Link } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import { CONTACT } from '../lib/contact';

const AboutPage = () => (
  <>
    <Seo title="À propos" description="D-BILLET est la plateforme de billetterie numérique de Djibouti pour les événements, le train et le ferry, portée par AMD Digital." path="/a-propos" />
    <PageHeader photo="train" title="La billetterie numérique, pensée à Djibouti">Une seule plateforme pour sortir, voyager en train et traverser le golfe de Tadjoura.</PageHeader>
    <div className="container-page section grid gap-12 grid-cols-1 lg:grid-cols-[1.4fr_1fr]">
      <div className="max-w-[68ch] space-y-9 leading-8 text-muted-foreground">
        <section><h2 className="title-3 text-foreground">Ce que nous faisons</h2><p className="mt-2">D-BILLET vend des billets d'événements, de train et de ferry, et les remet sous forme de QR code sur le téléphone du voyageur. Les organisateurs et les transporteurs y suivent leurs ventes et contrôlent les entrées.</p></section>
        <section><h2 className="title-3 text-foreground">Conçu pour le terrain</h2><p className="mt-2">Une page légère pour les réseaux 3G et 4G, des prix en francs djiboutiens, un paiement par téléphone, et des billets lisibles sans connexion : ces contraintes guident chaque choix.</p></section>
        <section><h2 className="title-3 text-foreground">Des billets vérifiables</h2><p className="mt-2">Chaque billet porte une signature numérique. L'agent peut vérifier son authenticité depuis son téléphone, même à bord, sans réseau.</p></section>
      </div>
      <aside className="surface h-fit p-6">
        <h2 className="title-3">D-BILLET</h2>
        <p className="mt-2 leading-7 text-muted-foreground">Un service d'AMD Digital, entreprise de services numériques.<br />{CONTACT.city}</p>
        <div className="mt-5 grid gap-3"><Link to="/aide#contact" className="btn btn-primary">Nous contacter</Link><Link to="/organisateurs" className="btn btn-secondary">Devenir organisateur</Link></div>
      </aside>
    </div>
  </>
);

export default AboutPage;
