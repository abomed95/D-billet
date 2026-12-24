import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut } from 'lucide-react';
import { LogoMark } from '../components/brand/Logo';
import { useAuth } from '../context/AuthContext';

/** Shell shared by the admin and organiser spaces. */
const ConsoleLayout = ({ title, home, items, role }) => {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const stripRef = useRef(null);
  const isActive = (path) => (path === home ? pathname === path : pathname.startsWith(path));

  // Phones: keep the current section visible in the scrolling strip.
  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname]);

  const signOut = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen">
        <Link to={home} className="flex items-center gap-3 px-6 py-6"><LogoMark className="h-9 w-9 text-gold" /><span><span className="block text-lg font-extrabold leading-tight">D-BILLET</span><span className="text-sm text-white/70">{title}</span></span></Link>
        <nav aria-label={title} className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {items.map(({ path, icon: Icon, label, testId }) => (
            <Link key={path} to={path} aria-current={isActive(path) ? 'page' : undefined} data-testid={testId} className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors ${isActive(path) ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
              <Icon size={19} aria-hidden="true" className={isActive(path) ? 'text-gold' : ''} /> {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/15 p-3">
          <p className="truncate px-3 pb-1 pt-1 text-sm font-semibold">{user?.full_name}<span className="block font-medium text-white/60">{user?.company_name || role}</span></p>
          <Link to="/" className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-white/75 hover:bg-white/10 hover:text-white"><ArrowLeft size={19} aria-hidden="true" /> Retour au site</Link>
          <button type="button" onClick={signOut} className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-white/75 hover:bg-white/10 hover:text-white"><LogOut size={19} aria-hidden="true" /> Déconnexion</button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-40 bg-navy text-white lg:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Link to={home} className="flex items-center gap-2.5 font-extrabold"><LogoMark className="h-7 w-7 text-gold" /> {title}</Link>
            <div className="flex"><Link to="/" aria-label="Retour au site" className="flex h-11 w-11 items-center justify-center"><ArrowLeft size={20} /></Link><button type="button" onClick={signOut} aria-label="Déconnexion" className="flex h-11 w-11 items-center justify-center"><LogOut size={20} /></button></div>
          </div>
          <nav ref={stripRef} aria-label={title} className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-2">
            {items.map(({ path, icon: Icon, label }) => (
              <Link key={path} to={path} aria-current={isActive(path) ? 'page' : undefined} className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold ${isActive(path) ? 'bg-primary text-primary-foreground' : 'text-white/80'}`}><Icon size={17} aria-hidden="true" /> {label}</Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-7xl p-4 md:p-8"><Outlet /></main>
      </div>
    </div>
  );
};

export default ConsoleLayout;
