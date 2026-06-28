/**
 * Optional minimongo-backed storage adapter.
 *
 * Exposed at `@radical-imaging/fhircast-client/minimongo`. minimongo is NOT a
 * hard dependency — to keep this adapter installable and testable without it,
 * the caller constructs the minimongo db and hands it in:
 *
 *   import { MinimongoDb } from 'minimongo';   // or `new minimongo.MemoryDb()`
 *   import { createMinimongoAdapter } from '@radical-imaging/fhircast-client/minimongo';
 *   const db = new MinimongoDb();
 *   const storage = await createMinimongoAdapter(db);
 *   const ctx = createContext({ ...cfg, storage });
 *
 * minimongo keys documents by `_id`; FHIR resources key by `id`, so the adapter
 * maps between them. Collections are created lazily per resourceType. The
 * resulting object satisfies the {@link StorageAdapter} contract (async).
 *
 * @param {{ addCollection: Function, getCollection?: Function, collections?: object }} db
 *   A minimongo db instance (MemoryDb / IndexedDb / etc.).
 * @param {{ collectionName?: (resourceType: string) => string }} [opts]
 * @returns {Promise<import('./StorageAdapter.js').StorageAdapter>}
 */
export async function createMinimongoAdapter(db, opts = {}) {
  if (!db || typeof db.addCollection !== 'function') {
    throw new Error('createMinimongoAdapter requires a minimongo db instance');
  }
  const nameFor = opts.collectionName || ((resourceType) => `fhir_${resourceType}`);
  const ensured = new Map();

  function addCollection(name) {
    return new Promise((resolve, reject) => {
      // minimongo's addCollection signature is (name, [options], [success], [error]).
      try {
        db.addCollection(name, () => resolve(db[name]), reject);
      } catch (err) {
        reject(err);
      }
    });
  }

  async function collection(resourceType) {
    const name = nameFor(resourceType);
    if (db[name]) {
      return db[name];
    }
    if (!ensured.has(name)) {
      ensured.set(name, addCollection(name));
    }
    return ensured.get(name);
  }

  return {
    async upsert(resourceType, resource) {
      if (!resource || resource.id == null) {
        throw new Error('minimongo adapter upsert requires a resource with an `id`');
      }
      const col = await collection(resourceType);
      const doc = { ...resource, _id: String(resource.id) };
      return new Promise((resolve, reject) => col.upsert(doc, () => resolve(), reject));
    },

    async get(resourceType, id) {
      const col = await collection(resourceType);
      return new Promise((resolve, reject) =>
        col.findOne({ _id: String(id) }, {}, (doc) => resolve(doc || undefined), reject)
      );
    },

    async find(resourceType, query) {
      const col = await collection(resourceType);
      return new Promise((resolve, reject) =>
        col.find(query || {}).fetch((docs) => resolve(docs), reject)
      );
    },

    async remove(resourceType, id) {
      const col = await collection(resourceType);
      return new Promise((resolve, reject) => col.remove(String(id), () => resolve(), reject));
    },
  };
}
