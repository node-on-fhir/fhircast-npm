import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuthorizationUrl, SmartAuthSession } from '../src/auth/smart/index.js';

/** Minimal Web Storage stub. */
function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

test('buildAuthorizationUrl encodes PKCE + launch params', () => {
  const url = buildAuthorizationUrl({
    authorizationEndpoint: 'https://auth/authorize',
    clientId: 'client-1',
    redirectUri: 'https://app/cb',
    scope: 'launch openid',
    state: 'st',
    codeChallenge: 'chal',
    iss: 'https://fhir',
    launch: 'L1',
  });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://auth/authorize');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('client_id'), 'client-1');
  assert.equal(u.searchParams.get('code_challenge'), 'chal');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('aud'), 'https://fhir');
  assert.equal(u.searchParams.get('launch'), 'L1');
});

test('SmartAuthSession persists token and honors expiry', () => {
  let now = 1_000_000;
  const session = new SmartAuthSession({ storage: memStorage(), now: () => now });

  session.saveToken({ access_token: 'tok', expires_in: 60 });
  assert.equal(session.getAccessToken(), 'tok');

  now += 61 * 1000; // past expiry
  assert.equal(session.getStoredToken(), null);
  assert.equal(session.getAccessToken(), undefined);
});

test('SmartAuthSession requires a storage area when no global exists', () => {
  if (typeof globalThis.sessionStorage !== 'undefined') {
    // Runtime provides a global Web Storage (e.g. Node 25, browsers) — the
    // constructor legitimately falls back to it, so the throw path doesn't apply.
    const session = new SmartAuthSession();
    assert.ok(session, 'falls back to global sessionStorage');
    return;
  }
  assert.throws(() => new SmartAuthSession({ storage: undefined }), /requires a Web Storage area/);
});
