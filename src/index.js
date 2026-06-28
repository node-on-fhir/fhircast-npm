/**
 * @radical-imaging/fhircast-client — public, headless-safe surface.
 *
 * Importing this module touches no browser globals at load time; transports are
 * only resolved when a client is constructed. The SMART-on-FHIR OAuth flow
 * (which needs browser redirects) lives behind the separate `./smart` subpath,
 * and the optional minimongo store behind `./minimongo`.
 */

// Config / entry points
export { createContext, fromParams } from './config.js';

// FHIR REST
export { FhirClient } from './fhir/FhirClient.js';
export {
  subscribeToQueryLog,
  getQueryLog,
  clearQueryLog,
  addLogEntry,
} from './fhir/queryLog.js';

// FHIRcast
export { FhircastClient } from './fhircast/FhircastClient.js';
export {
  SubscriptionParams,
  SubscriptionMode,
  EventType,
  WebSocketStatus,
} from './fhircast/events.js';
export {
  DEFAULT_HUB_URL,
  DEFAULT_WS_URL,
  DEFAULT_TOPIC,
  DEFAULT_SECRET,
  DEFAULT_LEASE,
  WEBSOCKET_CHANNEL_TYPE,
  MAX_RECONNECT_ATTEMPTS,
  DEFAULT_SELECTED_EVENTS,
  EVENT_OPTIONS,
} from './fhircast/constants.js';

// Auth
export { staticToken, fromGetter, resolveTokenProvider } from './auth/tokenProvider.js';

// Storage
export { InMemoryStore } from './store/StorageAdapter.js';

// Utilities
export { Emitter } from './util/emitter.js';
export { generateEndpointId } from './util/uuid.js';
export { resolveFetch, resolveWebSocket } from './transport.js';
