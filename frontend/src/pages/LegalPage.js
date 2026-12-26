import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { FileWarning } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import PageHeader from '../components/PageHeader';
import { formatDate } from '../lib/format';
import Seo from '../components/Seo';
import { API_BASE, isPrerender } from '../lib/api';
import { loadPrerenderLegalPage, loadPrerenderTerms } from '../lib/prerender';
import { readPrerenderState, savePrerenderState } from '../lib/prerenderState';
import NotFoundPage from './NotFoundPage';

const PAGES = {
  mentions: { title: 'Mentions légales', path: '/legal/mentions', description: "Éditeur, contact et responsabilité de la plateforme D-BILLET." },
  terms: { title: "Conditions d'utilisation", path: '/terms', description: "Règles d'utilisation de D-BILLET pour les réservations, les paiements et les billets numériques." },
  cgv: { title: 'Conditions générales de vente', path: '/legal/cgv', description: 'Commandes, prix, paiement et remise des billets D-BILLET.' },
  refund: { title: 'Politique de remboursement', path: '/legal/refund', description: "Annulation d'un événement, d'un train ou d'une traversée : comment demander un remboursement." },
  privacy: { title: 'Politique de confidentialité', path: '/legal/privacy', description: 'Les données que D-BILLET collecte, pourquoi, et vos droits.' },
  support: { title: 'Support client', path: '/legal/support', description: "Contacter l'assistance D-BILLET pour un billet, un paiement ou une réservation." },
};

/** The API stores a small markdown subset: "# ", "## " and "- ". */
const parse = (content = '') =>
  content.split('\n').reduce((blocks, raw) => {
    const line = raw.trim();
    const last = blocks[blocks.length - 1];
    if (line.startsWith('## ')) blocks.push({ tag: 'h2', text: line.slice(3) });
    else if (line.startsWith('# ')) blocks.push({ tag: 'h1', text: line.slice(2) });
    else if (line.startsWith('- ')) {
      if (last?.tag === 'ul') last.items.push(line.slice(2));
      else blocks.push({ tag: 'ul', items: [line.slice(2)] });
    } else if (line) blocks.push({ tag: 'p', text: line });
    return blocks;
  }, []);

const LegalPage = ({ page: fixedPage }) => {
  const params = useParams();
  const page = fixedPage || params.page;
  const config = PAGES[page];
  const [content, setContent] = useState(readPrerenderState(`legal-${page}`));
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!config) return;
    setFailed(false);
    setContent(readPrerenderState(`legal-${page}`));
    try {
      const data = isPrerender
        ? await (page === 'terms' ? loadPrerenderTerms() : loadPrerenderLegalPage(page))
        : (await axios.get(`${API_BASE}${config.path}`)).data;
      savePrerenderState(`legal-${page}`, data);
      setContent(data);
    } catch {
      setFailed(true);
    }
  }, [page, config]);

  useEffect(() => {
    load();
  }, [load]);

  if (!config) return <NotFoundPage />;

  return (
    <>
      <Seo title={config.title} description={config.description} path={config.path} />
      <PageHeader title={config.title}>{content?.last_updated && `Dernière mise à jour : ${formatDate(content.last_updated)}`}</PageHeader>
      <div className="container-page grid gap-10 py-10 grid-cols-1 lg:grid-cols-[240px_1fr] lg:py-14">
        <nav aria-label="Pages légales" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:gap-1 lg:px-0">
          {Object.entries(PAGES).filter(([key]) => key !== 'support').map(([key, item]) => (
            <Link key={key} to={item.path} aria-current={key === page ? 'page' : undefined} className={`flex min-h-[44px] shrink-0 items-center rounded-xl px-3.5 text-[15px] font-semibold ${key === page ? 'bg-accent text-primary' : 'text-muted-foreground hover:bg-secondary'}`}>{item.title}</Link>
          ))}
        </nav>
        <article className="max-w-[70ch] leading-8 text-white/85">
          {content ? (
            parse(content.content).map((block, index) => {
              if (block.tag === 'h1') return null; // already the page title
              if (block.tag === 'h2') return <h2 key={index} className="title-3 mb-2 mt-9 text-foreground first:mt-0">{block.text}</h2>;
              if (block.tag === 'ul') return <ul key={index} className="my-3 list-disc space-y-1.5 pl-5">{block.items.map((item) => <li key={item}>{item}</li>)}</ul>;
              return <p key={index} className="mb-3">{block.text}</p>;
            })
          ) : failed ? (
            <EmptyState icon={FileWarning} title="Texte indisponible" action={<button type="button" onClick={load} className="btn btn-primary">Réessayer</button>}>Vérifiez votre connexion, puis réessayez.</EmptyState>
          ) : (
            <div className="h-72 animate-pulse rounded-2xl bg-secondary" role="status" aria-label="Chargement" />
          )}
        </article>
      </div>
    </>
  );
};

export default LegalPage;
