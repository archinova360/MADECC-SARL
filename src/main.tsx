import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ToastProvider } from './components/Toast.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { registerSW } from 'virtual:pwa-register';
import { initCsrfProtection } from './lib/csrf.ts';

// Promote non-blocking Google Fonts stylesheet once loaded
if (typeof document !== 'undefined') {
  const fontLink = document.getElementById('madecc-google-fonts') as HTMLLinkElement | null;
  if (fontLink) {
    fontLink.media = 'all';
  }
}

// Defer PWA service worker registration so initial render & LCP are unobstructed,
// and actively verify newly deployed builds so live users always see the latest release.
if (typeof window !== 'undefined') {
  const SW_UPDATE_INTERVAL_MS = 5 * 60 * 1000;
  const RELOADED_BUILD_KEY = 'madecc_reloaded_build_id';
  let reloadingForSwUpdate = false;
  let activeRegistration: ServiceWorkerRegistration | null = null;

  const purgeNonFontCaches = async () => {
    if (!('caches' in window)) return;
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== 'google-fonts-cache' && key !== 'gstatic-fonts-cache')
          .map((key) => caches.delete(key))
      );
    } catch {
      // Ignore cache purge errors on restricted origins
    }
  };

  const checkLiveBuildVersion = async () => {
    if (import.meta.env.DEV || typeof __APP_BUILD_ID__ === 'undefined') return;
    if (document.visibilityState !== 'visible') return;
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const liveBuildId = typeof data?.buildId === 'string' ? data.buildId : '';
      if (!liveBuildId || liveBuildId === __APP_BUILD_ID__) return;
      if (window.sessionStorage.getItem(RELOADED_BUILD_KEY) === liveBuildId) return;
      window.sessionStorage.setItem(RELOADED_BUILD_KEY, liveBuildId);
      await purgeNonFontCaches();
      await activeRegistration?.update().catch(() => {});
      if (!reloadingForSwUpdate) {
        reloadingForSwUpdate = true;
        window.location.reload();
      }
    } catch {
      // Offline or transient network error
    }
  };

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloadingForSwUpdate) return;
      reloadingForSwUpdate = true;
      window.location.reload();
    });

    const scheduleSw = () => {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          purgeNonFontCaches().finally(() => {
            updateSW(true).catch(() => {});
          });
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          activeRegistration = registration;
          const checkUpdate = () => {
            if (document.visibilityState === 'visible') {
              registration.update().catch(() => {});
              void checkLiveBuildVersion();
            }
          };
          registration.update().catch(() => {});
          document.addEventListener('visibilitychange', checkUpdate);
          window.addEventListener('focus', checkUpdate);
          window.addEventListener('online', checkUpdate);
          window.setInterval(checkUpdate, SW_UPDATE_INTERVAL_MS);
        },
      });
      void checkLiveBuildVersion();
    };
    const triggerDeferredSw = () => {
      const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number };
      if (typeof win.requestIdleCallback === 'function') {
        win.requestIdleCallback(scheduleSw, { timeout: 2000 });
      } else {
        window.setTimeout(scheduleSw, 800);
      }
    };
    if (document.readyState === 'complete') {
      triggerDeferredSw();
    } else {
      window.addEventListener('load', triggerDeferredSw, { once: true });
    }
  } else if (!import.meta.env.DEV) {
    window.addEventListener('load', () => {
      void checkLiveBuildVersion();
      document.addEventListener('visibilitychange', () => void checkLiveBuildVersion());
      window.addEventListener('focus', () => void checkLiveBuildVersion());
      window.setInterval(() => void checkLiveBuildVersion(), SW_UPDATE_INTERVAL_MS);
    }, { once: true });
  }
}

// Initialize global CSRF protection headers for all write requests
initCsrfProtection();

// Gracefully handle development HMR WebSocket disconnection errors in dev mode only
if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reasonStr = String(event.reason?.message || event.reason || '');
    if (
      reasonStr.includes('WebSocket') ||
      reasonStr.includes('websocket') ||
      reasonStr.includes('WebSocket closed without opened') ||
      reasonStr.includes('failed to connect to websocket')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation?.();
    }
  });

  window.addEventListener('error', (event) => {
    const messageStr = String(event.message || event.error?.message || '');
    if (
      messageStr.includes('WebSocket') ||
      messageStr.includes('websocket') ||
      messageStr.includes('WebSocket closed without opened') ||
      messageStr.includes('failed to connect to websocket')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation?.();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>,
);
