/**
 * Transport resolution.
 *
 * The original extension called the browser globals `fetch` and `WebSocket`
 * directly. To support headless/Node consumers (where these globals "may or may
 * not be available"), every entry point lets callers inject an implementation
 * and otherwise falls back to `globalThis`.
 */

/**
 * @param {typeof fetch} [injected] - e.g. undici/node-fetch in Node.
 * @returns {typeof fetch}
 */
export function resolveFetch(injected) {
  if (typeof injected === 'function') {
    return injected;
  }
  const globalFetch =
    typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
      ? globalThis.fetch
      : undefined;
  if (!globalFetch) {
    throw new Error(
      'No fetch implementation available. Pass `fetch` in options (e.g. undici / node-fetch) ' +
        'or run in an environment with a global fetch.'
    );
  }
  // Bind to globalThis to avoid "Illegal invocation" in browsers.
  return globalFetch.bind(globalThis);
}

/**
 * @param {typeof WebSocket} [injected] - e.g. the `ws` package in Node.
 * @returns {typeof WebSocket}
 */
export function resolveWebSocket(injected) {
  if (typeof injected === 'function') {
    return injected;
  }
  const globalWS =
    typeof globalThis !== 'undefined' && typeof globalThis.WebSocket === 'function'
      ? globalThis.WebSocket
      : undefined;
  if (!globalWS) {
    throw new Error(
      'No WebSocket implementation available. Pass `WebSocket` in options (e.g. the `ws` package) ' +
        'or run in an environment with a global WebSocket.'
    );
  }
  return globalWS;
}
