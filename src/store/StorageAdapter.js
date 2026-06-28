/**
 * Storage adapter contract + default in-memory implementation.
 *
 * The original extension cached FHIR resources in module-level `Map`/`Set`
 * objects (`_store` in `index.js`). Here that becomes a small, swappable
 * interface so consumers can register their own backing store (e.g. minimongo,
 * a Redux slice, IndexedDB) via a callback while getting a working default.
 *
 * @typedef {Object} StorageAdapter
 * @property {(resourceType: string, resource: object) => (void|Promise<void>)} upsert
 *   Insert or replace a resource (keyed by `resource.id`).
 * @property {(resourceType: string, id: string) => (object|undefined|Promise<object|undefined>)} get
 *   Fetch one resource by id.
 * @property {(resourceType: string, query?: object) => (object[]|Promise<object[]>)} find
 *   Return all resources of a type, optionally filtered by shallow equality.
 * @property {(resourceType: string, id: string) => (void|Promise<void>)} remove
 *   Delete one resource by id.
 */

/**
 * Default zero-dependency store. `Map<resourceType, Map<id, resource>>`.
 * @implements {StorageAdapter}
 */
export class InMemoryStore {
  constructor() {
    /** @type {Map<string, Map<string, object>>} */
    this._collections = new Map();
  }

  /** @param {string} resourceType */
  _col(resourceType) {
    if (!this._collections.has(resourceType)) {
      this._collections.set(resourceType, new Map());
    }
    return this._collections.get(resourceType);
  }

  upsert(resourceType, resource) {
    if (!resource || resource.id == null) {
      throw new Error('InMemoryStore.upsert requires a resource with an `id`');
    }
    this._col(resourceType).set(String(resource.id), resource);
  }

  get(resourceType, id) {
    return this._col(resourceType).get(String(id));
  }

  find(resourceType, query) {
    const all = [...this._col(resourceType).values()];
    if (!query) {
      return all;
    }
    const keys = Object.keys(query);
    return all.filter((r) => keys.every((k) => r[k] === query[k]));
  }

  remove(resourceType, id) {
    this._col(resourceType).delete(String(id));
  }

  /** Drop everything (test/teardown helper). */
  clear() {
    this._collections.clear();
  }
}
