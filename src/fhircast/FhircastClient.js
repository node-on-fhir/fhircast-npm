import { Emitter } from '../util/emitter.js';
import { generateEndpointId } from '../util/uuid.js';
import { resolveFetch, resolveWebSocket } from '../transport.js';
import { resolveTokenProvider } from '../auth/tokenProvider.js';
import { SubscriptionParams, SubscriptionMode, WebSocketStatus } from './events.js';
import {
  DEFAULT_SECRET,
  DEFAULT_LEASE,
  WEBSOCKET_CHANNEL_TYPE,
  MAX_RECONNECT_ATTEMPTS,
} from './constants.js';

/**
 * Framework-agnostic FHIRcast subscription client.
 *
 * This is the pure-protocol core extracted from `useFhircastSubscription.ts`.
 * The React state (`wsStatus`, `receivedEvents`) becomes emitter output; the
 * refs (`wsRef`, `unsubscribedRef`, reconnect bookkeeping) become instance
 * fields. Behavior is preserved:
 *  - form-encoded POST to the hub (`hub.mode`, `hub.channel.endpoint`, …)
 *  - `serverWsUrl` override for proxied `hub.channel.endpoint`
 *  - wait for the binding message before resolving `subscribe()`
 *  - auto-ACK `{ id, status: '200' }` within the spec's 10s window
 *  - exponential reconnect backoff `min(1000 * 2^(n-1), 4000)`, 3 attempts
 *  - best-effort unsubscribe POST
 *
 * Events: `status` (Closed|Opening|Open), `event` (ReceivedEvent), `open`,
 * `reconnecting` ({ attempt, delay }), `error`.
 */
export class FhircastClient extends Emitter {
  /**
   * @param {Object} [options]
   * @param {string} [options.hubUrl]
   * @param {string} [options.wsUrl]
   * @param {string} [options.topic]
   * @param {string[]} [options.events]
   * @param {string} [options.secret]
   * @param {number} [options.lease]
   * @param {string} [options.serverWsUrl] - real WS URL for hub.channel.endpoint before proxy rewrite.
   * @param {typeof fetch} [options.fetch]
   * @param {typeof WebSocket} [options.WebSocket]
   * @param {string} [options.token]
   * @param {Function} [options.getToken]
   * @param {import('../auth/tokenProvider.js').TokenProvider} [options.tokenProvider]
   * @param {Function} [options.setTimeout] - injectable for deterministic tests.
   * @param {Function} [options.clearTimeout]
   */
  constructor(options = {}) {
    super();
    this.hubUrl = options.hubUrl;
    this.wsUrl = options.wsUrl;
    this.topic = options.topic;
    this.events = options.events || [];
    this.secret = options.secret != null ? options.secret : DEFAULT_SECRET;
    this.lease = options.lease != null ? options.lease : DEFAULT_LEASE;
    this.serverWsUrl = options.serverWsUrl;

    this._fetch = resolveFetch(options.fetch);
    this._WebSocket = resolveWebSocket(options.WebSocket);
    this._tokens = resolveTokenProvider(options);
    this._setTimeout = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    this._clearTimeout = options.clearTimeout || ((id) => clearTimeout(id));

    /** @type {string} */
    this.status = WebSocketStatus.Closed;
    /** @type {import('./events.js').ReceivedEvent[]} */
    this.receivedEvents = [];

    this._ws = null;
    this._fullWsUrl = null;
    this._endpointId = null;
    this._unsubscribed = false;
    this._reconnectAttempts = 0;
    this._reconnectTimer = null;
  }

  _setStatus(status) {
    this.status = status;
    this.emit('status', status);
  }

  _wsOpenState() {
    // `ws` (Node) and browser WebSocket both expose OPEN === 1.
    return this._WebSocket.OPEN != null ? this._WebSocket.OPEN : 1;
  }

  async _postToHub(mode, endpointId) {
    // Use serverWsUrl for hub.channel.endpoint (what the hub sees after proxy),
    // but wsUrl for the actual WebSocket connection (through the proxy).
    const endpointWsUrl = this.serverWsUrl || this.wsUrl;
    const params = new URLSearchParams();
    params.set(SubscriptionParams.mode, mode);
    params.set(SubscriptionParams.topic, this.topic);
    params.set(SubscriptionParams.events, this.events.join(','));
    params.set(SubscriptionParams.secret, this.secret);
    params.set(SubscriptionParams.lease, String(this.lease));
    params.set(SubscriptionParams.channelType, WEBSOCKET_CHANNEL_TYPE);
    params.set(SubscriptionParams.channelEndpoint, `${endpointWsUrl}/${endpointId}`);

    const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    const token = await this._tokens.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return this._fetch(this.hubUrl, { method: 'POST', headers, body: params.toString() });
  }

  /**
   * Subscribe to the hub and open the WebSocket. Resolves once the hub sends
   * the binding confirmation. Per-call overrides merge into the instance config.
   * @param {{ hubUrl?: string, wsUrl?: string, topic?: string, events?: string[], secret?: string, lease?: number, serverWsUrl?: string }} [overrides]
   * @returns {Promise<void>}
   */
  async subscribe(overrides = {}) {
    for (const key of ['hubUrl', 'wsUrl', 'topic', 'events', 'secret', 'lease', 'serverWsUrl']) {
      if (overrides[key] !== undefined) {
        this[key] = overrides[key];
      }
    }

    // Close any existing connection first.
    if (this._ws) {
      this._ws.close();
      this._ws = null;
    }

    const endpointId = generateEndpointId();
    this._endpointId = endpointId;

    // 1. HTTP POST to hub.
    const response = await this._postToHub(SubscriptionMode.subscribe, endpointId);
    if (!response.ok) {
      throw new Error(`Hub subscription failed: ${response.status} ${response.statusText}`);
    }

    // 2. Use the server-returned WebSocket endpoint URL (per FHIRcast spec §2-4).
    const body = await response.json();
    this._fullWsUrl = body['hub.channel.endpoint'] || `${this.wsUrl}/${endpointId}`;

    this._setStatus(WebSocketStatus.Opening);
    this._unsubscribed = false;
    this._reconnectAttempts = 0;

    return new Promise((resolve, reject) => {
      this._connect(this._fullWsUrl, resolve, reject);
    });
  }

  /**
   * Open a socket and attach handlers. `resolve`/`reject` are only supplied for
   * the initial connection; reconnect sockets pass neither.
   */
  _connect(url, resolve, reject) {
    const ws = new this._WebSocket(url);
    this._ws = ws;

    ws.onopen = () => {
      this.emit('open');
    };

    ws.onmessage = (e) => this._handleMessage(ws, e, resolve);

    ws.onclose = (evt) => this._handleClose(evt);

    ws.onerror = (err) => {
      this.emit('error', err);
      // Only the initial connection rejects its promise (matches original).
      if (reject) {
        this._setStatus(WebSocketStatus.Closed);
        this._ws = null;
        reject(new Error('WebSocket connection failed'));
      }
    };
  }

  _handleMessage(ws, e, resolve) {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch (err) {
      this.emit('error', err);
      return;
    }

    // Binding confirmation from hub (accept legacy and spec-compliant formats).
    if (data.bound === true || data['hub.mode'] === 'subscribe') {
      this._setStatus(WebSocketStatus.Open);
      if (resolve) {
        resolve();
      }
      return;
    }

    // FHIRcast event — prepend for newest-first ordering.
    const event = {
      id: data.id || generateEndpointId(),
      timestamp: data.timestamp || new Date().toISOString(),
      event: data.event || data,
    };
    this.receivedEvents = [event, ...this.receivedEvents];
    this.emit('event', event);

    // Send event ACK per FHIRcast spec (within 10s to avoid SyncError).
    if (data.id && ws.readyState === this._wsOpenState()) {
      ws.send(JSON.stringify({ id: data.id, status: '200' }));
    }
  }

  _handleClose() {
    this._ws = null;

    if (!this._unsubscribed && this._reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      const attempt = ++this._reconnectAttempts;
      const delay = Math.min(1000 * Math.pow(2, attempt - 1), 4000);
      this._setStatus(WebSocketStatus.Opening);
      this.emit('reconnecting', { attempt, delay });
      this._reconnectTimer = this._setTimeout(() => {
        this._reconnectTimer = null;
        if (this._unsubscribed) {
          return;
        }
        this._connect(this._fullWsUrl);
      }, delay);
    } else {
      this._setStatus(WebSocketStatus.Closed);
    }
  }

  /**
   * Close the WebSocket and POST a best-effort unsubscribe to the hub.
   * @returns {Promise<void>}
   */
  async unsubscribe() {
    this._unsubscribed = true;
    if (this._reconnectTimer) {
      this._clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._ws) {
      this._ws.close();
      this._ws = null;
    }
    this._setStatus(WebSocketStatus.Closed);

    const endpointId = this._endpointId;
    if (endpointId) {
      try {
        await this._postToHub(SubscriptionMode.unsubscribe, endpointId);
      } catch (err) {
        this.emit('error', err);
      }
    }
    this._endpointId = null;
  }

  /** Snapshot of received events (newest first). */
  getReceivedEvents() {
    return [...this.receivedEvents];
  }

  /**
   * Tear down all timers/sockets/listeners — equivalent to the hook's unmount
   * cleanup effect. Use when discarding the client.
   */
  dispose() {
    this._unsubscribed = true;
    if (this._reconnectTimer) {
      this._clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._ws) {
      this._ws.close();
      this._ws = null;
    }
    this.removeAllListeners();
  }
}
