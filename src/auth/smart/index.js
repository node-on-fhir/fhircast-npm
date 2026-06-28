/**
 * Optional SMART-on-FHIR OAuth2 + PKCE helpers (browser-oriented).
 *
 * Ported from the extension's `smartAuth.js`. This is a SEPARATE subpath export
 * (`@radical-imaging/fhircast-client/smart`) precisely because the full auth
 * flow needs browser redirect semantics and a Web Storage area — it is NOT part
 * of the headless-safe core. The pure helpers (`generatePKCE`,
 * `buildAuthorizationUrl`, discovery, token exchange) work anywhere `fetch` and
 * Web Crypto exist; only persistence + redirect are browser-bound, and the
 * storage is injectable so tests (and SSR) can supply a stub.
 *
 * The resolved token is meant to be wired into the core via a TokenProvider:
 *   import { fromGetter } from '@radical-imaging/fhircast-client';
 *   const session = new SmartAuthSession();
 *   const tokenProvider = fromGetter(() => session.getAccessToken());
 */
import { resolveFetch } from '../../transport.js';
import { addLogEntry } from '../../fhir/queryLog.js';

const SESSION_KEY = 'fhir_smart_auth_state';
const TOKEN_KEY = 'fhir_smart_token';

// --- Pure helpers (runtime-agnostic given fetch + Web Crypto) ---

/**
 * @param {string} issUrl
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export async function fetchSmartConfiguration(issUrl, opts = {}) {
  const doFetch = resolveFetch(opts.fetch);
  const url = `${issUrl}/.well-known/smart-configuration`;
  const entry = { timestamp: new Date().toISOString(), method: 'GET', url, status: 'pending', error: null };
  addLogEntry(entry);

  try {
    const response = await doFetch(url, { headers: { Accept: 'application/json' } });
    entry.status = response.status;
    if (!response.ok) {
      const text = await response.text();
      entry.error = text;
      throw new Error(`SMART discovery failed: ${response.status} ${text}`);
    }
    const config = await response.json();
    return {
      authorization_endpoint: config.authorization_endpoint,
      token_endpoint: config.token_endpoint,
    };
  } catch (error) {
    if (entry.status === 'pending') {
      entry.status = 'error';
    }
    entry.error = entry.error || error.message;
    throw error;
  }
}

function base64UrlEncode(buffer) {
  let str = '';
  for (const byte of buffer) {
    str += String.fromCharCode(byte);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Generate a PKCE verifier/challenge pair using Web Crypto. */
export async function generatePKCE() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  const codeVerifier = base64UrlEncode(array);

  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const codeChallenge = base64UrlEncode(new Uint8Array(digest));

  return { codeVerifier, codeChallenge };
}

export function buildAuthorizationUrl({
  authorizationEndpoint,
  clientId,
  redirectUri,
  scope,
  state,
  codeChallenge,
  iss,
  launch,
}) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    aud: iss,
  });
  if (launch) {
    params.set('launch', launch);
  }
  return `${authorizationEndpoint}?${params.toString()}`;
}

/**
 * @param {{ tokenEndpoint, code, clientId, redirectUri, codeVerifier, fetch?: typeof fetch }} args
 */
export async function exchangeCodeForToken({
  tokenEndpoint,
  code,
  clientId,
  redirectUri,
  codeVerifier,
  fetch: injectedFetch,
}) {
  const doFetch = resolveFetch(injectedFetch);
  const entry = { timestamp: new Date().toISOString(), method: 'POST', url: tokenEndpoint, status: 'pending', error: null };
  addLogEntry(entry);

  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });
    const response = await doFetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    entry.status = response.status;
    if (!response.ok) {
      const text = await response.text();
      entry.error = text;
      throw new Error(`Token exchange failed: ${response.status} ${text}`);
    }
    return response.json();
  } catch (error) {
    if (entry.status === 'pending') {
      entry.status = 'error';
    }
    entry.error = entry.error || error.message;
    throw error;
  }
}

/**
 * @param {{ fhirServerRoot, clientName, redirectUris, scope, fetch?: typeof fetch }} args
 */
export async function registerSmartClient({
  fhirServerRoot,
  clientName,
  redirectUris,
  scope,
  fetch: injectedFetch,
}) {
  const doFetch = resolveFetch(injectedFetch);
  const url = `${fhirServerRoot}/oauth/registration`;
  const entry = { timestamp: new Date().toISOString(), method: 'POST', url, status: 'pending', error: null };
  addLogEntry(entry);

  try {
    const body = {
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code'],
      response_types: ['code'],
      scope,
      token_endpoint_auth_method: 'client_secret_basic',
    };
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    entry.status = response.status;
    if (!response.ok) {
      const text = await response.text();
      entry.error = text;
      throw new Error(`Client registration failed: ${response.status} ${text}`);
    }
    return response.json();
  } catch (error) {
    if (entry.status === 'pending') {
      entry.status = 'error';
    }
    entry.error = entry.error || error.message;
    throw error;
  }
}

/**
 * Stateful session wrapping auth-state + token persistence. Storage defaults to
 * `globalThis.sessionStorage` (browser) but is injectable for tests / SSR.
 * Mirrors the original save/load/clear helpers in `smartAuth.js`.
 */
export class SmartAuthSession {
  /**
   * @param {{ storage?: Storage, now?: () => number }} [opts]
   */
  constructor(opts = {}) {
    this._storage =
      opts.storage ||
      (typeof globalThis !== 'undefined' ? globalThis.sessionStorage : undefined);
    if (!this._storage) {
      throw new Error(
        'SmartAuthSession requires a Web Storage area. Pass `storage` (e.g. window.sessionStorage) ' +
          'or run in a browser.'
      );
    }
    this._now = opts.now || (() => Date.now());
  }

  saveAuthState(data) {
    this._storage.setItem(SESSION_KEY, JSON.stringify(data));
  }

  loadAuthState() {
    const raw = this._storage.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  clearAuthState() {
    this._storage.removeItem(SESSION_KEY);
  }

  saveToken(tokenResponse) {
    const data = { ...tokenResponse, _savedAt: this._now() };
    this._storage.setItem(TOKEN_KEY, JSON.stringify(data));
  }

  getStoredToken() {
    const raw = this._storage.getItem(TOKEN_KEY);
    if (!raw) {
      return null;
    }
    try {
      const data = JSON.parse(raw);
      if (data.expires_in && data._savedAt) {
        const expiresAt = data._savedAt + data.expires_in * 1000;
        if (this._now() >= expiresAt) {
          this.clearToken();
          return null;
        }
      }
      return data;
    } catch {
      return null;
    }
  }

  clearToken() {
    this._storage.removeItem(TOKEN_KEY);
  }

  /** Convenience for wiring into a TokenProvider via `fromGetter`. */
  getAccessToken() {
    const data = this.getStoredToken();
    return data ? data.access_token : undefined;
  }
}
