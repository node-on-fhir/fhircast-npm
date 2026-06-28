/** Test doubles for fetch + WebSocket. */

/** Flush all pending microtasks (drains chained awaits in subscribe()). */
export function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Poll until the Nth mock socket has been constructed, then return it. */
export async function waitForSocket(MockWS, index = 0) {
  for (let i = 0; i < 100 && MockWS.instances.length <= index; i++) {
    await flush();
  }
  return MockWS.instances[index];
}

/** Build a Response-like object. */
export function mockResponse({ ok = true, status = 200, statusText = 'OK', json, text } = {}) {
  return {
    ok,
    status,
    statusText,
    json: async () => (typeof json === 'function' ? json() : json),
    text: async () => (typeof text === 'function' ? text() : text != null ? text : ''),
    arrayBuffer: async () => new ArrayBuffer(8),
  };
}

/**
 * A fetch mock that records calls and returns queued/handler responses.
 * @param {(url: string, init: object) => object | Promise<object>} handler
 */
export function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

/**
 * Mock WebSocket class factory. Constructed sockets are pushed to `instances`
 * so tests can drive `onopen`/`onmessage`/`onclose` and inspect `sent`.
 */
export function makeMockWebSocket() {
  const instances = [];

  class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;

    constructor(url) {
      this.url = url;
      this.readyState = MockWebSocket.OPEN;
      this.sent = [];
      this.closed = false;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      instances.push(this);
    }

    send(data) {
      this.sent.push(data);
    }

    close() {
      this.closed = true;
      this.readyState = MockWebSocket.CLOSED;
    }

    // --- test drivers ---
    emitOpen() {
      this.onopen && this.onopen();
    }
    emitMessage(obj) {
      this.onmessage && this.onmessage({ data: typeof obj === 'string' ? obj : JSON.stringify(obj) });
    }
    emitClose(evt = { code: 1006, reason: '' }) {
      this.onclose && this.onclose(evt);
    }
    emitError(err = new Error('ws error')) {
      this.onerror && this.onerror(err);
    }
  }

  MockWebSocket.instances = instances;
  return MockWebSocket;
}
