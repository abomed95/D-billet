import { Link, useLocation } from 'react-router-dom';
import { LogoMark } from '../components/brand/Logo';
import Seo from '../components/Seo';

const NotFoundPage = () => {
  const { pathname } = useLocation();
  return (
    <div className="container-page flex min-h-[70vh] flex-col items-center justify-center py-16 text-center">
      <Seo title="Page introuvable" description="Cette page n'existe pas ou a été déplacée." path={pathname} robots="noindex, follow" />
      <LogoMark className="h-14 w-14 text-primary" />
      <h1 className="title-1 mt-6">Cette page n'existe pas</h1>
      <p className="lead mt-3 max-w-md">Le lien est peut-être ancien. Repartez de l'accueil ou retrouvez vos billets.</p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row"><Link to="/" className="btn btn-primary">Accueil</Link><Link to="/my-tickets" className="btn btn-secondary">Mes billets</Link></div>
    </div>
  );
};

export default NotFoundPage;
