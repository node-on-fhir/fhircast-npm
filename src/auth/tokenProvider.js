/**
 * Pluggable bearer-token providers.
 *
 * Per the locked design decision, core auth is just "give me a bearer token".
 * Consumers pass a static `token`, an async `getToken()` callback, or a fully
 * formed provider object. The optional `./smart` submodule produces a provider
 * from a SMART-on-FHIR OAuth flow.
 *
 * @typedef {Object} TokenProvider
 * @property {() => (string|undefined|Promise<string|undefined>)} getToken
 */

/**
 * Provider that always yields the same token.
 * @param {string} token
 * @returns {TokenProvider}
 */
export function staticToken(token) {
  return { getToken: async () => token };
}

/**
 * Provider backed by a (possibly async) getter — e.g. one that reads from
 * session storage or refreshes on demand.
 * @param {() => (string|undefined|Promise<string|undefined>)} fn
 * @returns {TokenProvider}
 */
export function fromGetter(fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('fromGetter expects a function');
  }
  return { getToken: async () => fn() };
}

/**
 * Normalize the various accepted option shapes into a single TokenProvider.
 * Accepts `{ tokenProvider }`, `{ getToken }`, or `{ token }`; defaults to a
 * no-token provider so unauthenticated servers still work.
 * @param {{ token?: string, getToken?: Function, tokenProvider?: TokenProvider }} [options]
 * @returns {TokenProvider}
 */
export function resolveTokenProvider(options = {}) {
  const { token, getToken, tokenProvider } = options;
  if (tokenProvider && typeof tokenProvider.getToken === 'function') {
    return tokenProvider;
  }
  if (typeof getToken === 'function') {
    return fromGetter(getToken);
  }
  if (typeof token === 'string') {
    return staticToken(token);
  }
  return { getToken: async () => undefined };
}
