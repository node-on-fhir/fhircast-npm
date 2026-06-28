import { InMemoryStore } from './store/StorageAdapter.js';
import { FhirClient } from './fhir/FhirClient.js';
import { FhircastClient } from './fhircast/FhircastClient.js';
import { resolveTokenProvider } from './auth/tokenProvider.js';
import { DEFAULT_HUB_URL, DEFAULT_WS_URL, DEFAULT_TOPIC } from './fhircast/constants.js';

/**
 * Normalize a "URL-params-shaped" object into resolved config.
 *
 * This is the headless entry point the user asked for: the browser window may
 * or may not be available, so instead of reading `window.location` we accept a
 * plain object. In a browser, pass
 * `Object.fromEntries(new URLSearchParams(location.search))`; headless callers
 * pass an equivalent object. The `iss`-derivation mirrors `FhirCastPanel.tsx`
 * (hub at `${origin}/api/hub`, ws at `${ws-proto}//${host}/bind`).
 *
 * @param {Object} [params]
 * @param {string} [params.iss]
 * @param {string} [params.patient]
 * @param {string} [params.patientId]
 * @param {string} [params.hubUrl]
 * @param {string} [params.wsUrl]
 * @param {string} [params.topic]
 * @param {string} [params.fhirBaseUrl]
 * @param {string} [params.fhirServerRoot]
 * @returns {Object} resolved config (superset of input)
 */
export function fromParams(params = {}) {
  const out = { ...params };

  if (params.iss) {
    try {
      const issUrl = new URL(params.iss);
      out.fhirServerRoot = out.fhirServerRoot || issUrl.origin;
      out.hubUrl = out.hubUrl || `${issUrl.origin}/api/hub`;
      const wsProtocol = issUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      out.wsUrl = out.wsUrl || `${wsProtocol}//${issUrl.host}/bind`;
    } catch {
      // Ignore an unparseable iss and fall back to explicit/default URLs.
    }
  }

  out.patientId = out.patientId || params.patient;
  out.topic = out.topic || out.patientId || DEFAULT_TOPIC;
  if (out.fhirServerRoot && !out.fhirBaseUrl) {
    out.fhirBaseUrl = `${out.fhirServerRoot}/baseR4`;
  }

  return out;
}

/**
 * Build a context bundling shared transport/auth/storage so consumers can spin
 * up coordinated {@link FhirClient} and {@link FhircastClient} instances.
 *
 * @param {Object} [options] - typically the spread of {@link fromParams} plus
 *   `token`/`getToken`, optional `fetch`/`WebSocket`, and optional `storage`.
 * @returns {{ storage, tokenProvider, options, createFhirClient: Function, createFhircastClient: Function }}
 */
export function createContext(options = {}) {
  const storage = options.storage || new InMemoryStore();
  const tokenProvider = resolveTokenProvider(options);

  const shared = {
    fetch: options.fetch,
    WebSocket: options.WebSocket,
    tokenProvider,
    storage,
  };

  return {
    storage,
    tokenProvider,
    options,

    /**
     * @param {{ baseUrl?: string } & Object} [overrides]
     * @returns {FhirClient}
     */
    createFhirClient(overrides = {}) {
      const baseUrl = overrides.baseUrl || options.fhirBaseUrl;
      return new FhirClient(baseUrl, {
        serverRoot: options.fhirServerRoot,
        ...shared,
        ...overrides,
      });
    },

    /**
     * @param {Object} [overrides]
     * @returns {FhircastClient}
     */
    createFhircastClient(overrides = {}) {
      return new FhircastClient({
        hubUrl: options.hubUrl || DEFAULT_HUB_URL,
        wsUrl: options.wsUrl || DEFAULT_WS_URL,
        topic: options.topic || DEFAULT_TOPIC,
        events: options.events,
        serverWsUrl: options.serverWsUrl,
        ...shared,
        ...overrides,
      });
    },
  };
}
