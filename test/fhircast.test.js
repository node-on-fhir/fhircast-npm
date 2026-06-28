import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FhircastClient } from '../src/fhircast/FhircastClient.js';
import { mockFetch, mockResponse, makeMockWebSocket, waitForSocket } from './helpers/mocks.js';

function setup({ hubJson = { 'hub.channel.endpoint': 'ws://hub/bind/abc' } } = {}) {
  const MockWS = makeMockWebSocket();
  const fetchFn = mockFetch(() => mockResponse({ json: hubJson }));
  const timers = [];
  const client = new FhircastClient({
    hubUrl: 'http://hub/api/hub',
    wsUrl: 'ws://hub/bind',
    topic: 'patient-123',
    events: ['patient-open', 'imagingstudy-open'],
    fetch: fetchFn,
    WebSocket: MockWS,
    token: 'secret-token',
    // capture timers instead of real scheduling
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length - 1;
    },
    clearTimeout: () => {},
  });
  return { client, MockWS, fetchFn, timers };
}

/** subscribe(), wait for the socket, deliver the binding message, await resolve. */
async function subscribeAndBind(client, MockWS, bindMsg = { 'hub.mode': 'subscribe' }) {
  const p = client.subscribe();
  const ws = await waitForSocket(MockWS, 0);
  ws.emitOpen();
  ws.emitMessage(bindMsg);
  await p;
  return ws;
}

test('subscribe POSTs a spec-shaped form body with bearer auth', async () => {
  const { client, MockWS, fetchFn } = setup();
  const ws = await subscribeAndBind(client, MockWS);

  assert.equal(client.status, 'Open');
  const { url, init } = fetchFn.calls[0];
  assert.equal(url, 'http://hub/api/hub');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer secret-token');
  const body = new URLSearchParams(init.body);
  assert.equal(body.get('hub.mode'), 'subscribe');
  assert.equal(body.get('hub.topic'), 'patient-123');
  assert.equal(body.get('hub.events'), 'patient-open,imagingstudy-open');
  assert.equal(body.get('hub.channel.type'), 'websocket');
  assert.match(body.get('hub.channel.endpoint'), /^ws:\/\/hub\/bind\/[0-9a-f-]+$/i);
  // connects to the hub-returned endpoint
  assert.equal(ws.url, 'ws://hub/bind/abc');
});

test('received event is emitted and auto-ACKed', async () => {
  const { client, MockWS } = setup();
  const events = [];
  client.on('event', (e) => events.push(e));

  const ws = await subscribeAndBind(client, MockWS);
  ws.emitMessage({ id: 'evt-1', event: { 'hub.event': 'patient-open', 'hub.topic': 'patient-123' } });

  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'evt-1');
  assert.equal(client.getReceivedEvents().length, 1);
  // ACK sent on the wire
  assert.deepEqual(JSON.parse(ws.sent[0]), { id: 'evt-1', status: '200' });
});

test('status transitions Closed -> Opening -> Open', async () => {
  const { client, MockWS } = setup();
  const statuses = [];
  client.on('status', (s) => statuses.push(s));

  await subscribeAndBind(client, MockWS);
  assert.deepEqual(statuses, ['Opening', 'Open']);
});

test('unexpected close schedules an exponential-backoff reconnect', async () => {
  const { client, MockWS, timers } = setup();
  let ws = await subscribeAndBind(client, MockWS);

  // first unexpected close → 1s delay, reconnect scheduled
  ws.emitClose({ code: 1006 });
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 1000);

  // fire the scheduled reconnect → a new socket is created
  timers[0].fn();
  assert.equal(MockWS.instances.length, 2);

  // second close → 2s
  ws = MockWS.instances[1];
  ws.emitClose({ code: 1006 });
  assert.equal(timers[1].ms, 2000);
});

test('unsubscribe stops reconnect and POSTs unsubscribe (best effort)', async () => {
  const { client, MockWS, fetchFn } = setup();
  const ws = await subscribeAndBind(client, MockWS);

  await client.unsubscribe();

  assert.equal(client.status, 'Closed');
  assert.ok(ws.closed);
  // a second POST (unsubscribe) was sent
  assert.equal(fetchFn.calls.length, 2);
  assert.equal(new URLSearchParams(fetchFn.calls[1].init.body).get('hub.mode'), 'unsubscribe');

  // a later close must NOT schedule a reconnect
  ws.emitClose({ code: 1006 });
  assert.equal(client.status, 'Closed');
});

test('subscribe rejects when hub returns non-ok', async () => {
  const MockWS = makeMockWebSocket();
  const client = new FhircastClient({
    hubUrl: 'http://hub/api/hub',
    wsUrl: 'ws://hub/bind',
    topic: 't',
    events: ['patient-open'],
    fetch: mockFetch(() => mockResponse({ ok: false, status: 401, statusText: 'Unauthorized' })),
    WebSocket: MockWS,
  });
  await assert.rejects(() => client.subscribe(), /Hub subscription failed: 401 Unauthorized/);
  assert.equal(MockWS.instances.length, 0);
});

test('serverWsUrl is used for hub.channel.endpoint, wsUrl for the socket', async () => {
  const MockWS = makeMockWebSocket();
  const fetchFn = mockFetch(() => mockResponse({ json: {} })); // no hub endpoint → falls back to wsUrl/id
  const client = new FhircastClient({
    hubUrl: 'http://proxy/api/hub',
    wsUrl: 'ws://proxy/bind',
    serverWsUrl: 'wss://backend/bind',
    topic: 't',
    events: ['patient-open'],
    fetch: fetchFn,
    WebSocket: MockWS,
  });
  const ws = await subscribeAndBind(client, MockWS, { bound: true });

  const body = new URLSearchParams(fetchFn.calls[0].init.body);
  assert.match(body.get('hub.channel.endpoint'), /^wss:\/\/backend\/bind\//);
  assert.match(ws.url, /^ws:\/\/proxy\/bind\//);
});
