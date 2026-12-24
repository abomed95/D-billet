import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { LogoMark } from '../components/brand/Logo';
import Seo from '../components/Seo';
import Field from '../components/booking/Field';
import Backdrop from '../components/Backdrop';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../lib/api';
import { apiError } from '../lib/apiError';

const NEXT_KEY = 'dbillet_next';

/** Same-site paths only, or a crafted link could send people elsewhere. */
const safeNext = (value) => (value && /^\/(?![/\\])/.test(value) ? value : null);

const homeOf = (role) =>
  ({ admin: '/admin', organizer: '/organizer', ferry_organizer: '/transport-organizer', train_organizer: '/transport-organizer' })[role] || '/my-tickets';

const GoogleLogo = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
    <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2-2 3.2-4.8 3.2-8.1z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
  </svg>
);

const AuthPage = () => {
  const { login, register, completeOAuthLogin, createGuestSession, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [mode, setMode] = useState('login'); // login | register | guest
  const [form, setForm] = useState({ fullName: '', email: '', password: '', phone: '' });
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  const processed = useRef(false);

  const leave = useCallback(
    (account) => {
      let target = next;
      try {
        target = target || safeNext(sessionStorage.getItem(NEXT_KEY));
        sessionStorage.removeItem(NEXT_KEY);
      } catch {
        /* storage blocked */
      }
      navigate(target || homeOf(account.role), { replace: true });
    },
    [navigate, next]
  );

  useEffect(() => {
    if (processed.current) return;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const accessToken = hash.get('token');
    if (!accessToken && !hash.get('google_error')) return;
    processed.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (!accessToken) {
      setFailure('La connexion avec Google a échoué. Réessayez ou utilisez votre e-mail.');
      return;
    }
    setBusy(true);
    completeOAuthLogin(accessToken)
      .then(leave)
      .catch(() => {
        setFailure('La connexion avec Google a échoué. Réessayez ou utilisez votre e-mail.');
        setBusy(false);
      });
  }, [completeOAuthLogin, leave]);

  useEffect(() => {
    let active = true;
    axios.get(`${API_BASE}/auth/google/status`).then(({ data }) => active && setGoogle(Boolean(data?.enabled))).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Already signed in. A guest may still come here to open a real account.
  useEffect(() => {
    if (user && user.role !== 'guest' && !processed.current) leave(user);
  }, [user, leave]);

  const googleLogin = () => {
    try {
      if (next) sessionStorage.setItem(NEXT_KEY, next);
    } catch {
      /* storage blocked: lands on the default page instead */
    }
    window.location.assign(`${API_BASE}/auth/google/login?redirect_to=${encodeURIComponent(`${window.location.origin}/auth`)}`);
  };

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    if (mode !== 'login' && form.fullName.trim().length < 3) found.fullName = 'Indiquez votre nom complet.';
    if (mode === 'guest') {
      if (form.phone.replace(/\D/g, '').length < 8) found.phone = 'Indiquez un numéro à 8 chiffres au moins.';
    } else {
      if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = 'Indiquez une adresse e-mail valide.';
      if (!form.password) found.password = 'Indiquez votre mot de passe.';
      else if (mode === 'register' && form.password.length < 6) found.password = 'Choisissez au moins 6 caractères.';
    }
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    setFailure('');
    processed.current = true; // this handler decides where to go
    try {
      if (mode === 'guest') {
        await createGuestSession(form.phone.trim(), form.fullName.trim());
        leave({ role: 'guest' });
      } else {
        leave(mode === 'login' ? await login(form.email.trim(), form.password) : await register(form.email.trim(), form.password, form.fullName.trim()));
      }
    } catch (error) {
      setFailure(apiError(error, 'La connexion a échoué. Réessayez.'));
      setBusy(false);
    }
  };

  const TABS = [['login', 'Connexion'], ['register', 'Créer un compte'], ...(next ? [['guest', 'Sans compte']] : [])];

  return (
    <div className="relative">
      <Backdrop photo="event" priority />
      <div className="container-page relative flex justify-center py-10 md:py-16">
        <Seo title="Connexion et inscription" description="Accédez à vos billets et à vos réservations D-BILLET." path="/auth" robots="noindex, nofollow, noarchive" />
        <div className="w-full max-w-md">
          <LogoMark className="mx-auto h-12 w-12 text-primary" />
          <h1 className="title-2 mt-4 text-center">{next ? 'Encore une étape avant de réserver' : 'Votre espace D-BILLET'}</h1>
          <div className="surface mt-7 p-5 sm:p-7">
            <div role="group" aria-label="Mode d'accès" className={`grid gap-1 rounded-xl bg-muted p-1 ${next ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {TABS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={mode === id} onClick={() => { setMode(id); setErrors({}); setFailure(''); }} data-testid={`auth-tab-${id}`} className={`min-h-[44px] rounded-lg px-1.5 text-sm font-bold leading-tight ${mode === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{label}</button>
              ))}
            </div>

            {google && mode !== 'guest' && (
              <>
                <button type="button" onClick={googleLogin} disabled={busy} className="btn btn-secondary mt-5 w-full" data-testid="google-login-btn"><GoogleLogo /> Continuer avec Google</button>
                <p className="mt-4 flex items-center gap-3 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">ou avec votre e-mail</p>
              </>
            )}

            <form onSubmit={submit} noValidate className="mt-5 space-y-4">
              {mode === 'guest' && <p className="text-[15px] leading-6 text-muted-foreground">Vos billets seront accessibles depuis ce téléphone uniquement. Avec un compte, vous les retrouvez partout.</p>}
              {mode !== 'login' && <Field label="Nom complet" autoComplete="name" value={form.fullName} onChange={set('fullName')} error={errors.fullName} data-testid="register-fullname" />}
              {mode === 'guest' ? (
                <Field label="Téléphone" type="tel" inputMode="tel" autoComplete="tel" placeholder="77 XX XX XX" value={form.phone} onChange={set('phone')} error={errors.phone} data-testid="guest-phone" />
              ) : (
                <>
                  <Field label="E-mail" type="email" inputMode="email" autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} data-testid="auth-email" />
                  <div className="relative">
                    <Field label="Mot de passe" type={visible ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} error={errors.password} hint={mode === 'register' ? '6 caractères au moins.' : undefined} data-testid="auth-password" />
                    <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} className="absolute right-1 top-[28px] flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground">{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button>
                  </div>
                </>
              )}
              {failure && <p className="notice notice-danger" role="alert" data-testid="auth-error">{failure}</p>}
              <button type="submit" disabled={busy} className="btn btn-primary w-full" data-testid="auth-submit">
                {busy && <Loader2 size={18} aria-hidden="true" className="animate-spin" />}
                {mode === 'login' ? 'Se connecter' : mode === 'register' ? 'Créer mon compte' : 'Continuer sans compte'}
              </button>
            </form>
          </div>
          <p className="mt-5 text-center text-sm leading-6 text-muted-foreground">En continuant, vous acceptez les <Link to="/terms" className="link">conditions d'utilisation</Link>. Mot de passe oublié ? <Link to="/aide#contact" className="link">Contactez l'assistance</Link>.</p>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
