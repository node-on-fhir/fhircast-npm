import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromParams, createContext } from '../src/config.js';
import { FhirClient } from '../src/fhir/FhirClient.js';
import { FhircastClient } from '../src/fhircast/FhircastClient.js';
import { InMemoryStore } from '../src/store/StorageAdapter.js';
import { makeMockWebSocket } from './helpers/mocks.js';

test('fromParams derives hub/ws/fhir URLs from an https iss', () => {
  const cfg = fromParams({ iss: 'https://fhir.example.com:8443/auth/client', patient: 'p9' });
  assert.equal(cfg.fhirServerRoot, 'https://fhir.example.com:8443');
  assert.equal(cfg.hubUrl, 'https://fhir.example.com:8443/api/hub');
  assert.equal(cfg.wsUrl, 'wss://fhir.example.com:8443/bind');
  assert.equal(cfg.fhirBaseUrl, 'https://fhir.example.com:8443/baseR4');
  assert.equal(cfg.topic, 'p9');
  assert.equal(cfg.patientId, 'p9');
});

test('fromParams uses ws:// for an http iss and falls back to default topic', () => {
  const cfg = fromParams({ iss: 'http://localhost:3200' });
  assert.equal(cfg.wsUrl, 'ws://localhost:3200/bind');
  assert.equal(cfg.topic, 'DrXRay');
});

test('fromParams respects explicit overrides and tolerates bad iss', () => {
  const cfg = fromParams({ iss: 'not a url', hubUrl: 'http://x/hub', topic: 'custom' });
  assert.equal(cfg.hubUrl, 'http://x/hub');
  assert.equal(cfg.topic, 'custom');
});

test('createContext shares storage + token across clients', () => {
  const storage = new InMemoryStore();
  const ctx = createContext({
    ...fromParams({ iss: 'http://localhost:3200', patient: 'p1' }),
    token: 'abc',
    fetch: () => {},
    WebSocket: makeMockWebSocket(),
    storage,
  });

  const fhir = ctx.createFhirClient();
  const cast = ctx.createFhircastClient();

  assert.ok(fhir instanceof FhirClient);
  assert.ok(cast instanceof FhircastClient);
  assert.equal(fhir.baseUrl, 'http://localhost:3200/baseR4');
  assert.equal(cast.hubUrl, 'http://localhost:3200/api/hub');
  assert.equal(cast.topic, 'p1');
  assert.equal(ctx.storage, storage);
});
