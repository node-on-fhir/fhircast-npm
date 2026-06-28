import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../src/util/emitter.js';
import { generateEndpointId } from '../src/util/uuid.js';
import { resolveFetch, resolveWebSocket } from '../src/transport.js';

test('Emitter delivers events and unsubscribes', () => {
  const e = new Emitter();
  const seen = [];
  const off = e.on('x', (v) => seen.push(v));
  e.emit('x', 1);
  e.emit('x', 2);
  off();
  e.emit('x', 3);
  assert.deepEqual(seen, [1, 2]);
});

test('Emitter once fires a single time', () => {
  const e = new Emitter();
  let count = 0;
  e.once('y', () => count++);
  e.emit('y');
  e.emit('y');
  assert.equal(count, 1);
});

test('Emitter isolates a throwing listener and re-emits as error', () => {
  const e = new Emitter();
  const errors = [];
  e.on('error', (err) => errors.push(err));
  e.on('boom', () => {
    throw new Error('kaboom');
  });
  e.emit('boom');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, 'kaboom');
});

test('generateEndpointId returns a uuid-shaped string', () => {
  const id = generateEndpointId();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

test('resolveFetch prefers injected over global', () => {
  const injected = () => {};
  assert.equal(resolveFetch(injected), injected);
});

test('resolveWebSocket prefers injected and throws when none', () => {
  const W = class {};
  assert.equal(resolveWebSocket(W), W);
  // No global WebSocket in Node test runtime → should throw without injection.
  const hadGlobal = typeof globalThis.WebSocket === 'function';
  if (!hadGlobal) {
    assert.throws(() => resolveWebSocket(), /No WebSocket implementation/);
  }
});
