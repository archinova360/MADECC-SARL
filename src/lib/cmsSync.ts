import { useEffect, useRef } from 'react';

export type CmsSyncScope =
  | 'all'
  | 'pages'
  | 'settings'
  | 'services'
  | 'projects'
  | 'blogs'
  | 'banners'
  | 'gallery'
  | 'team'
  | 'documents'
  | 'faqs'
  | 'legal'
  | 'tenders'
  | 'sustainability'
  | 'reviews'
  | 'media';

const SYNC_EVENT_NAME = 'madecc:cms-updated';
const SYNC_CHANNEL_NAME = 'madecc-cms-sync';
const SYNC_STORAGE_KEY = 'madecc_cms_sync_signal';

export function notifyCmsContentUpdated(scope: CmsSyncScope = 'all'): void {
  if (typeof window === 'undefined') return;
  const payload = { scope, ts: Date.now() };

  try {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail: payload }));
  } catch {
    // Ignore custom event dispatch errors in restricted environments
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }

  try {
    window.localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function useCmsSyncListener(
  scopes: CmsSyncScope | CmsSyncScope[],
  onUpdate: (scope: CmsSyncScope) => void
): void {
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;
  const scopesKey = Array.isArray(scopes) ? scopes.join(',') : scopes;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const allowed = new Set(scopesKey.split(',').filter(Boolean));
    const matches = (incomingScope?: string) => {
      const s = incomingScope || 'all';
      return s === 'all' || allowed.has('all') || allowed.has(s);
    };

    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ scope?: CmsSyncScope }>)?.detail;
      if (matches(detail?.scope)) {
        callbackRef.current((detail?.scope as CmsSyncScope) || 'all');
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key !== SYNC_STORAGE_KEY || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue);
        if (matches(parsed?.scope)) {
          callbackRef.current((parsed?.scope as CmsSyncScope) || 'all');
        }
      } catch {
        // Ignore malformed storage payload
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        channel.onmessage = (ev) => {
          const scope = ev?.data?.scope;
          if (matches(scope)) {
            callbackRef.current((scope as CmsSyncScope) || 'all');
          }
        };
      }
    } catch {
      channel = null;
    }

    window.addEventListener(SYNC_EVENT_NAME, handleCustom as EventListener);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener(SYNC_EVENT_NAME, handleCustom as EventListener);
      window.removeEventListener('storage', handleStorage);
      try {
        channel?.close();
      } catch {
        // Ignore close errors
      }
    };
  }, [scopesKey]);
}
