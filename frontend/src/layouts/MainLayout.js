import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CalendarDays, Home, LayoutDashboard, LogOut, Menu, Ship, ShoppingCart, Ticket, TrainFront, UserRound, WifiOff, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import Footer from '../components/Footer';
import PWAInstallPrompt from '../components/PWAInstallPrompt';
import Logo from '../components/brand/Logo';

const NAV = [
  ['/events', 'Événements'],
  ['/train', 'Train'],
  ['/ferry', 'Ferry'],
  ['/organisateurs', 'Organisateurs'],
  ['/aide', 'Aide'],
];

const TABS = [
  { path: '/', icon: Home, label: 'Accueil', testId: 'nav-accueil' },
  { path: '/events', icon: CalendarDays, label: 'Événements', testId: 'nav-événements' },
  { path: '/train', icon: TrainFront, label: 'Train', testId: 'nav-train' },
  { path: '/ferry', icon: Ship, label: 'Ferry', testId: 'nav-ferry' },
];

const dashboardOf = (role) =>
  ({
    admin: { path: '/admin', label: 'Administration' },
    organizer: { path: '/organizer', label: 'Espace organisateur' },
    ferry_organizer: { path: '/transport-organizer', label: 'Espace transport' },
    train_organizer: { path: '/transport-organizer', label: 'Espace transport' },
  })[role];

const useOnline = () => {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
};

const MainLayout = () => {
  const { user, logout } = useAuth();
  const { cartCount } = useCart();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const online = useOnline();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  const toggleRef = useRef(null);
  const dashboard = dashboardOf(user?.role);

  // New page: close the menu, start at the top, or at the linked section.
  useEffect(() => {
    setMenu(false);
    if (hash) {
      const timer = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 60);
      return () => clearTimeout(timer);
    }
    window.scrollTo(0, 0);
    return undefined;
  }, [pathname, hash]);

  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setMenu(false);
        toggleRef.current?.focus();
      }
    };
    const onDown = (event) => {
      if (!menuRef.current?.contains(event.target) && !toggleRef.current?.contains(event.target)) setMenu(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menu]);

  const signOut = async () => {
    setMenu(false);
    await logout();
    navigate('/');
  };

  const menuItem = 'flex min-h-[48px] items-center gap-3 rounded-xl px-3 font-semibold hover:bg-muted';

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#contenu" className="sr-only z-[80] rounded-xl bg-card px-4 py-3 font-bold text-primary focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Aller au contenu</a>

      <header className="sticky top-0 z-50 border-b border-border bg-card">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Link to="/" aria-label="D-BILLET, accueil"><Logo /></Link>

          <nav aria-label="Navigation principale" className="hidden items-center gap-1 lg:flex">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => `flex h-11 items-center rounded-xl px-3.5 text-[15px] font-semibold transition-colors ${isActive ? 'bg-accent text-primary' : 'text-foreground hover:bg-muted'}`}>
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="relative flex items-center gap-1.5">
            {cartCount > 0 && (
              <Link to="/cart" className="relative flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted" aria-label={`Panier, ${cartCount} billet${cartCount > 1 ? 's' : ''}`} data-testid="nav-cart">
                <ShoppingCart size={21} aria-hidden="true" />
                <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">{cartCount}</span>
              </Link>
            )}
            {!user && <Link to="/auth" className="hidden h-11 items-center rounded-xl px-3.5 text-[15px] font-semibold hover:bg-muted lg:flex" data-testid="nav-login-desktop">Connexion</Link>}
            <Link to="/events" className="btn btn-primary hidden min-h-[44px] sm:inline-flex">Réserver maintenant</Link>
            <button
              ref={toggleRef}
              type="button"
              onClick={() => setMenu((open) => !open)}
              aria-expanded={menu}
              aria-controls="site-menu"
              aria-label={menu ? 'Fermer le menu' : user ? 'Ouvrir mon menu' : 'Ouvrir le menu'}
              className={`h-11 items-center justify-center gap-2 rounded-xl px-2.5 hover:bg-muted ${user ? 'flex' : 'flex lg:hidden'}`}
              data-testid="nav-menu"
            >
              {menu ? <X size={24} /> : <Menu size={24} />}
              {user && <span aria-hidden="true" className="hidden h-8 w-8 items-center justify-center rounded-full bg-navy text-sm font-bold text-gold sm:flex">{user.full_name?.charAt(0).toUpperCase() || 'D'}</span>}
            </button>

            {menu && (
              <div id="site-menu" ref={menuRef} className="absolute right-0 top-[56px] z-50 max-h-[calc(100vh-90px)] w-[min(320px,calc(100vw-2rem))] animate-fade-in overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-[0_24px_48px_-16px_rgba(0,0,0,0.35)]">
                {user && (
                  <div className="border-b border-border pb-2">
                    <div className="px-3 py-2">
                      <p className="truncate font-bold">{user.full_name || 'Mon compte'}</p>
                      {(user.email || user.phone) && <p className="truncate text-sm text-muted-foreground">{user.role === 'guest' ? user.phone : user.email || user.phone}</p>}
                    </div>
                    <Link to="/my-tickets" className={menuItem}><Ticket size={20} aria-hidden="true" className="text-primary" /> Mes billets</Link>
                    <Link to="/compte" className={menuItem}><UserRound size={20} aria-hidden="true" className="text-primary" /> Mon compte</Link>
                    {dashboard && <Link to={dashboard.path} className={menuItem}><LayoutDashboard size={20} aria-hidden="true" className="text-primary" /> {dashboard.label}</Link>}
                  </div>
                )}
                <nav aria-label="Menu" className="py-2 lg:hidden">
                  {NAV.map(([to, label]) => <Link key={to} to={to} className={menuItem}>{label}</Link>)}
                </nav>
                {user ? (
                  <button type="button" onClick={signOut} className={`${menuItem} w-full border-t border-border text-destructive`} data-testid="logout-btn"><LogOut size={20} aria-hidden="true" /> Déconnexion</button>
                ) : (
                  <Link to="/auth" className="btn btn-secondary w-full">Se connecter ou créer un compte</Link>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {!online && (
        <p role="status" className="flex items-center justify-center gap-2 bg-navy px-4 py-2 text-center text-sm font-semibold text-white">
          <WifiOff size={16} aria-hidden="true" /> Vous êtes hors ligne. Vos billets enregistrés restent accessibles.
        </p>
      )}

      <main id="contenu" tabIndex={-1} className="flex-1 outline-none">
        <div key={pathname} className="animate-page"><Outlet /></div>
      </main>

      {/* On phones the tab bar is enough: the footer only closes the home page. */}
      <Footer className={pathname === '/' ? '' : 'hidden md:block'} />
      {/* Never over a purchase: the banner would cover the buttons. */}
      {['/', '/my-tickets', '/compte'].includes(pathname) && <PWAInstallPrompt />}
      <div className="h-16 lg:hidden" aria-hidden="true" />

      <nav aria-label="Raccourcis" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card lg:hidden">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5">
          {[...TABS, user
            ? { path: '/my-tickets', icon: Ticket, label: 'Billets', testId: 'nav-profile' }
            : { path: '/auth', icon: UserRound, label: 'Compte', testId: 'nav-login' }].map(({ path, icon: Icon, label, testId }) => {
            const active = path === '/' ? pathname === '/' : pathname.startsWith(path);
            return (
              <Link key={path} to={path} aria-current={active ? 'page' : undefined} data-testid={testId} className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? 'text-primary' : 'text-muted-foreground'}`}>
                {active && <span aria-hidden="true" className="absolute top-0 h-[3px] w-10 rounded-b bg-primary" />}
                <Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export default MainLayout;
