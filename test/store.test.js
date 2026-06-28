import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStore } from '../src/store/StorageAdapter.js';
import { createMinimongoAdapter } from '../src/store/minimongoAdapter.js';

test('InMemoryStore upsert/get/find/remove', () => {
  const s = new InMemoryStore();
  s.upsert('Patient', { resourceType: 'Patient', id: 'p1', active: true });
  s.upsert('Patient', { resourceType: 'Patient', id: 'p2', active: false });

  assert.equal(s.get('Patient', 'p1').id, 'p1');
  assert.equal(s.find('Patient').length, 2);
  assert.deepEqual(s.find('Patient', { active: true }).map((r) => r.id), ['p1']);

  s.remove('Patient', 'p1');
  assert.equal(s.get('Patient', 'p1'), undefined);
  assert.equal(s.find('Patient').length, 1);
});

test('InMemoryStore upsert requires an id', () => {
  const s = new InMemoryStore();
  assert.throws(() => s.upsert('Patient', { resourceType: 'Patient' }), /requires a resource with an `id`/);
});

// Fake minimongo db implementing just enough of the API the adapter uses.
function fakeMinimongoDb() {
  const db = {
    collections: {},
    addCollection(name, success) {
      const docs = new Map();
      db[name] = {
        upsert(doc, success2) {
          docs.set(doc._id, doc);
          success2 && success2();
        },
        findOne(sel, opts, success2) {
          success2(docs.get(sel._id) || null);
        },
        find(query) {
          return {
            fetch(success2) {
              const all = [...docs.values()];
              const keys = Object.keys(query || {});
              success2(all.filter((d) => keys.every((k) => d[k] === query[k])));
            },
          };
        },
        remove(id, success2) {
          docs.delete(String(id));
          success2 && success2();
        },
      };
      success && success();
    },
  };
  return db;
}

test('minimongo adapter satisfies the storage contract', async () => {
  const adapter = await createMinimongoAdapter(fakeMinimongoDb());
  await adapter.upsert('ImagingStudy', { resourceType: 'ImagingStudy', id: 's1', status: 'available' });
  const got = await adapter.get('ImagingStudy', 's1');
  assert.equal(got.status, 'available');
  assert.equal(got._id, 's1');

  const found = await adapter.find('ImagingStudy', { status: 'available' });
  assert.equal(found.length, 1);

  await adapter.remove('ImagingStudy', 's1');
  assert.equal(await adapter.get('ImagingStudy', 's1'), undefined);
});

test('minimongo adapter rejects a non-db argument', async () => {
  await assert.rejects(() => createMinimongoAdapter({}), /requires a minimongo db instance/);
});
