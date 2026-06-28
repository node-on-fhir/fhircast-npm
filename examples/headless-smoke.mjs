/**
 * Runnable headless example — proves the library works with NO browser globals,
 * using mocked transports so it needs no live hub.
 *
 *   node examples/headless-smoke.mjs
 *
 * Replace the mocks with real `fetch` (Node 18+ global) and the `ws` package to
 * talk to a real FHIRcast hub.
 */
import { createContext, fromParams } from '../src/index.js';

// --- mock transports (swap for real fetch + `ws` in production) ---
function mockFetch() {
  return async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => ({ 'hub.channel.endpoint': 'ws://localhost:3200/bind/demo' }),
    text: async () => '',
  });
}

class MockWebSocket {
  static OPEN = 1;
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    setTimeout(() => {
      this.onopen?.();
      // hub confirms binding…
      this.onmessage?.({ data: JSON.stringify({ 'hub.mode': 'subscribe' }) });
      // …then pushes an imagingstudy-open event
      this.onmessage?.({
        data: JSON.stringify({
          id: 'evt-1',
          event: { 'hub.event': 'imagingstudy-open', 'hub.topic': 'patient-123' },
        }),
      });
    }, 5);
  }
  send(data) {
    console.log('→ ACK to hub:', data);
  }
  close() {
    this.onclose?.({ code: 1000 });
  }
}

const ctx = createContext({
  ...fromParams({ iss: 'http://localhost:3200', patient: 'patient-123' }),
  getToken: async () => 'demo-bearer-token',
  fetch: mockFetch(),
  WebSocket: MockWebSocket,
});

const cast = ctx.createFhircastClient();
cast.on('status', (s) => console.log('status:', s));
cast.on('event', (e) => console.log('event:', e.event['hub.event'], 'topic', e.event['hub.topic']));

await cast.subscribe({ events: ['patient-open', 'imagingstudy-open'] });
console.log('received so far:', cast.getReceivedEvents().length);
await cast.unsubscribe();
console.log('done.');
