import { useCallback, useEffect, useState } from 'react';
import { Download, Share, Plus, X } from 'lucide-react';

const DISMISS_KEY = 'dbillet-pwa-install-dismissed';
const DISMISS_DAYS = 14;

const isStandalone = () =>
  (typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(display-mode: standalone)').matches) ||
  (typeof navigator !== 'undefined' && navigator.standalone === true);

const isIos = () =>
  typeof navigator !== 'undefined' &&
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !/crios|fxios|edgios/i.test(navigator.userAgent);

const recentlyDismissed = () => {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!ts) return false;
    return Date.now() - ts < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
};

const PWAInstallPrompt = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [visible, setVisible] = useState(false);
  const [iosMode, setIosMode] = useState(false);

  const dismiss = useCallback(() => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* ignore storage errors */
    }
  }, []);

  useEffect(() => {
    // Prerender / already installed / recently dismissed -> never show
    if (
      (typeof navigator !== 'undefined' && navigator.userAgent === 'ReactSnap') ||
      isStandalone() ||
      recentlyDismissed()
    ) {
      return undefined;
    }

    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
      setVisible(true);
    };

    const handleAppInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
      try {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    // iOS Safari never fires beforeinstallprompt: show manual instructions.
    let iosTimer;
    if (isIos()) {
      iosTimer = setTimeout(() => {
        setIosMode(true);
        setVisible(true);
      }, 2500);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (iosTimer) clearTimeout(iosTimer);
    };
  }, []);

  const handleInstall = useCallback(async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch {
      /* ignore */
    }
    setDeferredPrompt(null);
    setVisible(false);
  }, [deferredPrompt]);

  if (!visible) return null;

  return (
    <div className="fixed bottom-20 left-1/2 z-[45] lg:bottom-6 w-[min(94vw,460px)] -translate-x-1/2 px-1">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[0_24px_48px_-16px_rgba(16,27,53,0.35)]">
        <button
          onClick={dismiss}
          className="absolute right-1 top-1 z-10 flex h-11 w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          aria-label="Fermer"
          data-testid="pwa-dismiss"
        >
          <X size={18} />
        </button>

        <div className="relative flex items-start gap-3 pr-6">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-accent">
            <img src="/images/icon-192.png" alt="D-Billet" className="h-8 w-8 rounded-xl object-cover" />
          </div>
          <div className="flex-1">
            <p className="font-bold text-foreground">Installer D-BILLET</p>
            {iosMode ? (
              <p className="mt-1 text-sm leading-6 text-foreground/80">
                Appuyez sur{' '}
                <Share size={13} className="mx-0.5 inline align-text-bottom text-primary" />
                puis sur <span className="text-foreground">« Sur l'écran d'accueil »</span>{' '}
                <Plus size={13} className="mx-0.5 inline align-text-bottom text-primary" />
                pour installer l'application.
              </p>
            ) : (
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Accédez à vos billets plus vite : ajoutez l'application à votre écran d'accueil.
              </p>
            )}
          </div>
        </div>

        {!iosMode && (
          <div className="relative mt-4 flex gap-2">
            <button
              onClick={handleInstall}
              className="btn btn-primary flex-1"
              data-testid="pwa-install-btn"
            >
              <Download size={16} />
              Installer l'application
            </button>
            <button
              onClick={dismiss}
              className="btn btn-secondary"
            >
              Plus tard
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default PWAInstallPrompt;
