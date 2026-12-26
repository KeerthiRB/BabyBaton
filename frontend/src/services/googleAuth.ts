import type { UserIdentity } from '../types';

declare global {
  interface ImportMeta {
    readonly env?: Record<string, string>;
  }
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (res: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => { requestAccessToken: (cfg?: { prompt?: string; hint?: string }) => void };
          revoke: (token: string, done?: () => void) => void;
        };
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | number | boolean>
          ) => void;
          prompt: (momentListener?: (notification: { isNotDisplayed: () => boolean; isSkippedMoment: () => boolean }) => void) => void;
          disableAutoSelect: () => void;
        };
      };
    };
  }
}

// Least-privilege Drive scope: BabyBaton can ONLY read/write files & folders created by BabyBaton.
export const SCOPES: string[] = ['https://www.googleapis.com/auth/drive.file'];

const PLACEHOLDER_CLIENT_ID = 'YOUR_CLIENT_ID.apps.googleusercontent.com';
const DEFAULT_EXPIRY_S = 3599;
const EXPIRY_BUFFER_S = 300;
const AUTH_TIMEOUT_MS = 60_000;

let runtimeClientId = '';
let tokenClient: { requestAccessToken: (cfg?: { prompt?: string; hint?: string }) => void } | null = null;
let inFlightRequest: Promise<string> | null = null;
let authInitialized = false;
let idClientInitialized = false;

// In-memory only: NEVER localStorage, sessionStorage, or IndexedDB.
let cachedAccessToken: string | null = null;
let tokenExpiryTime: number | null = null;
let cachedIdToken: string | null = null;
let idTokenExpiryTime: number | null = null;
let cachedUser: UserIdentity | null = null;

let pendingResolve: ((token: string) => void) | null = null;
let pendingReject: ((err: Error) => void) | null = null;
let idTokenListener: ((user: UserIdentity, idToken: string) => void) | null = null;

export function resolveClientId(): string {
  if (runtimeClientId.trim()) return runtimeClientId.trim();
  const envVal = (import.meta.env?.VITE_GOOGLE_CLIENT_ID || '').trim();
  return envVal;
}

export function isClientIdConfigured(): boolean {
  const cid = resolveClientId();
  return Boolean(
    cid &&
      cid !== PLACEHOLDER_CLIENT_ID &&
      cid.endsWith('.apps.googleusercontent.com')
  );
}

export function setRuntimeClientId(clientId: string): void {
  runtimeClientId = clientId.trim();
  authInitialized = false;
  idClientInitialized = false;
  tokenClient = null;
}

export function setAccessToken(token: string, expiresInSeconds = DEFAULT_EXPIRY_S): void {
  cachedAccessToken = token;
  tokenExpiryTime = Date.now() + (expiresInSeconds - EXPIRY_BUFFER_S) * 1000;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const parts = jwt.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google ID token.');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  const jsonText = new TextDecoder().decode(bytes);
  return JSON.parse(jsonText) as Record<string, unknown>;
}

export function setIdToken(idToken: string): UserIdentity {
  const payload = decodeJwtPayload(idToken);
  const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : Date.now() + 3300 * 1000;
  cachedIdToken = idToken;
  idTokenExpiryTime = exp - 120_000;
  const user: UserIdentity = {
    sub: String(payload.sub || ''),
    email: String(payload.email || ''),
    name: String(payload.name || payload.email || 'Parent'),
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
  cachedUser = user;
  return user;
}

export function getCachedUser(): UserIdentity | null {
  return cachedUser;
}

export function getIdToken(): string | null {
  if (cachedIdToken && idTokenExpiryTime && Date.now() < idTokenExpiryTime) {
    return cachedIdToken;
  }
  return null;
}

export function initGoogleIdSignIn(
  onSignIn: (user: UserIdentity, idToken: string) => void,
  clientId = resolveClientId()
): boolean {
  idTokenListener = onSignIn;
  if (typeof window === 'undefined' || !window.google?.accounts?.id) return false;
  if (!clientId || clientId === PLACEHOLDER_CLIENT_ID) return false;

  if (!idClientInitialized) {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        if (!response.credential) return;
        try {
          const user = setIdToken(response.credential);
          idTokenListener?.(user, response.credential);
        } catch (err) {
          console.error('Failed to parse Google ID token:', err);
        }
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    idClientInitialized = true;
  }
  return true;
}

export function renderGoogleSignInButton(container: HTMLElement): boolean {
  if (typeof window === 'undefined' || !window.google?.accounts?.id || !idClientInitialized) {
    return false;
  }
  container.innerHTML = '';
  window.google.accounts.id.renderButton(container, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'continue_with',
    shape: 'pill',
    width: Math.min(340, container.clientWidth || 320),
  });
  return true;
}

export function initGoogleAuth(clientId = resolveClientId()): void {
  if (authInitialized || typeof window === 'undefined' || !window.google?.accounts?.oauth2) return;
  if (!clientId || clientId === PLACEHOLDER_CLIENT_ID) {
    console.warn('VITE_GOOGLE_CLIENT_ID is not configured.');
    return;
  }

  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES.join(' '),
    callback: (res) => {
      const [resolve, reject] = [pendingResolve, pendingReject];
      pendingResolve = pendingReject = null;
      if (res.error) return reject?.(new Error(res.error_description || res.error));
      if (!res.access_token) return reject?.(new Error('No access_token returned by GSI.'));
      if (!resolve) return;
      setAccessToken(res.access_token, res.expires_in || DEFAULT_EXPIRY_S);
      resolve(res.access_token);
    },
    error_callback: (err) => {
      const reject = pendingReject;
      pendingResolve = pendingReject = null;
      reject?.(new Error(err.message || err.type || 'popup_closed_or_blocked'));
    },
  });
  authInitialized = true;
}

export function hasValidAccessToken(): boolean {
  return Boolean(cachedAccessToken && tokenExpiryTime && Date.now() < tokenExpiryTime);
}

export function clearAccessToken(): void {
  cachedAccessToken = tokenExpiryTime = null;
  const reject = pendingReject;
  pendingResolve = pendingReject = inFlightRequest = null;
  reject?.(new Error('Authentication cleared'));
}

export function clearAllAuth(): void {
  clearAccessToken();
  cachedIdToken = null;
  idTokenExpiryTime = null;
  cachedUser = null;
  if (typeof window !== 'undefined' && window.google?.accounts?.id) {
    window.google.accounts.id.disableAutoSelect();
  }
}

export function revokeAccessToken(): void {
  const token = cachedAccessToken;
  clearAllAuth();
  if (token && typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(token, () => {});
  }
}

export const DRIVE_AUTH_EXPIRED_EVENT = 'babybaton:drive-auth-expired';

function notifyDriveAuthExpired(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DRIVE_AUTH_EXPIRED_EVENT));
  }
}

export async function getAccessToken(
  options: { interactive?: boolean; prompt?: string; forceFresh?: boolean } = { interactive: true }
): Promise<string> {
  if (hasValidAccessToken() && cachedAccessToken) return cachedAccessToken;
  if (!options.interactive) {
    notifyDriveAuthExpired();
    throw new Error(
      '401 Unauthorized: Google Drive session expired. Tap "Reconnect Google Drive" to continue.'
    );
  }
  if (!authInitialized) initGoogleAuth();
  if (!tokenClient) {
    throw new Error(
      'Google Identity Services is not ready. Configure VITE_GOOGLE_CLIENT_ID and reload.'
    );
  }

  // If the user explicitly taps Reconnect / Authorize again while a previous popup was blocked
  // or orphaned by Mobile Chrome, cancel the stale pending promise so this tap opens a fresh popup immediately.
  if (inFlightRequest) {
    if (options.forceFresh !== false) {
      pendingResolve = null;
      pendingReject = null;
      inFlightRequest = null;
    } else {
      return inFlightRequest;
    }
  }

  const client = tokenClient;
  const reqConfig: { prompt?: string; hint?: string } = {};
  if (options.prompt !== undefined) reqConfig.prompt = options.prompt;
  if (cachedUser?.email) reqConfig.hint = cachedUser.email;

  inFlightRequest = new Promise<string>((resolve, reject) => {
    const tid = window.setTimeout(() => {
      if (!pendingReject) return;
      pendingResolve = pendingReject = inFlightRequest = null;
      reject(
        new Error(
          'popup_blocked: Google authorization timed out or was blocked by your browser. Tap Authorize again (or open in Chrome instead of an in-app browser).'
        )
      );
    }, AUTH_TIMEOUT_MS);

    pendingResolve = (t) => {
      window.clearTimeout(tid);
      inFlightRequest = null;
      resolve(t);
    };
    pendingReject = (e) => {
      window.clearTimeout(tid);
      inFlightRequest = null;
      reject(e);
    };
    try {
      client.requestAccessToken(reqConfig);
    } catch (err) {
      window.clearTimeout(tid);
      pendingResolve = pendingReject = inFlightRequest = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return inFlightRequest;
}

export async function fetchWorkspaceApi<T = unknown>(
  url: string,
  init: RequestInit = {},
  options: { interactive?: boolean; rawResponse?: boolean } = { interactive: false }
): Promise<T> {
  // Always default interactive=false here so background/post-await Drive calls
  // (like file uploads after image compression) NEVER spawn an async popup that Mobile Chrome auto-blocks.
  const token = await getAccessToken({ interactive: options.interactive === true });
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    clearAccessToken();
    notifyDriveAuthExpired();
    throw new Error(
      '401 Unauthorized: Google Drive session expired. Tap "Reconnect Google Drive" to continue.'
    );
  }
  if (!res.ok) {
    throw new Error(`Google Drive API Error (${res.status}): ${(await res.text()) || res.statusText}`);
  }
  if (options.rawResponse) {
    return res as unknown as T;
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
