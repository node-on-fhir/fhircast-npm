import { resolveFetch } from '../transport.js';
import { resolveTokenProvider } from '../auth/tokenProvider.js';
import { addLogEntry, notifyListeners } from './queryLog.js';

/**
 * FHIR R4 REST client.
 *
 * Ported from the framework-agnostic `fhirClient.js` in the OHIF extension. The
 * only behavioral changes from the original are:
 *  - `fetch` is injected (defaults to `globalThis.fetch`) for headless use.
 *  - the bearer token comes from a {@link TokenProvider} instead of a raw
 *    `authToken` arg, so SMART/refresh flows can plug in.
 *  - successful reads optionally write through to a {@link StorageAdapter},
 *    giving consumers a local FHIR cache for free.
 *
 * The resource helpers (`readPatient`, `searchImagingStudies`, …) hit the same
 * endpoints as the original `fetchPatient` / `fetchImagingStudies` / etc.
 */
export class FhirClient {
  /**
   * @param {string} baseUrl - FHIR base, e.g. `https://host/baseR4`.
   * @param {Object} [options]
   * @param {typeof fetch} [options.fetch]
   * @param {string} [options.token]
   * @param {Function} [options.getToken]
   * @param {import('../auth/tokenProvider.js').TokenProvider} [options.tokenProvider]
   * @param {import('../store/StorageAdapter.js').StorageAdapter} [options.storage]
   * @param {string} [options.serverRoot] - non-FHIR root for DICOM/WADO fetches.
   */
  constructor(baseUrl, options = {}) {
    if (!baseUrl) {
      throw new Error('FhirClient requires a baseUrl');
    }
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.serverRoot = options.serverRoot ? String(options.serverRoot).replace(/\/$/, '') : this.baseUrl;
    this._fetch = resolveFetch(options.fetch);
    this._tokens = resolveTokenProvider(options);
    this._storage = options.storage || null;
  }

  async _authHeaders() {
    const token = await this._tokens.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  /**
   * Write a resource (and bundle entries) through to storage, if configured.
   * @param {object} resource
   */
  async _cache(resource) {
    if (!this._storage || !resource) {
      return;
    }
    if (resource.resourceType === 'Bundle' && Array.isArray(resource.entry)) {
      for (const e of resource.entry) {
        const r = e && e.resource;
        if (r && r.resourceType && r.id != null) {
          await this._storage.upsert(r.resourceType, r);
        }
      }
      return;
    }
    if (resource.resourceType && resource.id != null) {
      await this._storage.upsert(resource.resourceType, resource);
    }
  }

  /**
   * Generic FHIR GET. Mirrors `fhirFetch` in the original client.
   * @param {string} path - leading-slash path appended to baseUrl.
   * @param {{ accept?: string, responseType?: 'json'|'arraybuffer' }} [opts]
   */
  async fetch(path, { accept, responseType } = {}) {
    const url = `${this.baseUrl}${path}`;
    const entry = {
      timestamp: new Date().toISOString(),
      method: 'GET',
      url,
      status: 'pending',
      error: null,
    };
    addLogEntry(entry);

    const headers = { Accept: accept || 'application/fhir+json', ...(await this._authHeaders()) };

    try {
      const response = await this._fetch(url, { headers });
      entry.status = response.status;
      notifyListeners();

      if (!response.ok) {
        const text = await response.text();
        entry.error = text;
        notifyListeners();
        throw new Error(`FHIR request failed: ${response.status} ${text}`);
      }

      if (responseType === 'arraybuffer') {
        return response.arrayBuffer();
      }
      return response.json();
    } catch (error) {
      if (entry.status === 'pending') {
        entry.status = 'error';
      }
      entry.error = error.message;
      notifyListeners();
      throw error;
    }
  }

  /**
   * Generic FHIR POST. Mirrors `fhirPost` in the original client.
   * @param {string} path
   * @param {object} body
   */
  async post(path, body) {
    const url = `${this.baseUrl}${path}`;
    const entry = {
      timestamp: new Date().toISOString(),
      method: 'POST',
      url,
      status: 'pending',
      error: null,
    };
    addLogEntry(entry);

    const headers = {
      'Content-Type': 'application/fhir+json',
      Accept: 'application/fhir+json',
      ...(await this._authHeaders()),
    };

    try {
      const response = await this._fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
      entry.status = response.status;
      notifyListeners();
      if (!response.ok) {
        const text = await response.text();
        entry.error = text;
        notifyListeners();
        throw new Error(`FHIR POST failed: ${response.status} ${text}`);
      }
      return response.json();
    } catch (error) {
      if (entry.status === 'pending') {
        entry.status = 'error';
      }
      entry.error = error.message;
      notifyListeners();
      throw error;
    }
  }

  // --- Resource helpers (same endpoints as the original extension) ---

  /** @param {string} patientId */
  async readPatient(patientId) {
    const resource = await this.fetch(`/Patient/${patientId}`);
    await this._cache(resource);
    return resource;
  }

  /** @param {string} patientId */
  async searchImagingStudies(patientId) {
    const bundle = await this.fetch(`/ImagingStudy?patient=${patientId}`);
    await this._cache(bundle);
    return bundle;
  }

  /** @param {string} imagingStudyId */
  async readImagingStudy(imagingStudyId) {
    const resource = await this.fetch(`/ImagingStudy/${imagingStudyId}`);
    await this._cache(resource);
    return resource;
  }

  /** @param {{ patientId: string, imagingStudyId?: string }} params */
  async searchDocumentReferences({ patientId, imagingStudyId } = {}) {
    let path = `/DocumentReference?patient=${patientId}&type=http://loinc.org|18748-4`;
    if (imagingStudyId) {
      path += `&related=ImagingStudy/${imagingStudyId}`;
    }
    const bundle = await this.fetch(path);
    await this._cache(bundle);
    return bundle;
  }

  /** @param {object} resource */
  createDocumentReference(resource) {
    return this.post('/DocumentReference', resource);
  }

  /**
   * Fetch a DICOM (or any binary) file relative to `serverRoot`, returning an
   * ArrayBuffer. Mirrors `fetchDicomFile` in the original client.
   * @param {string} fileUrl
   */
  async fetchDicomFile(fileUrl) {
    const url = fileUrl.startsWith('http') ? fileUrl : `${this.serverRoot}${fileUrl}`;
    const entry = {
      timestamp: new Date().toISOString(),
      method: 'GET',
      url,
      status: 'pending',
      error: null,
    };
    addLogEntry(entry);

    const headers = await this._authHeaders();
    try {
      const response = await this._fetch(url, { headers });
      entry.status = response.status;
      notifyListeners();
      if (!response.ok) {
        throw new Error(`DICOM fetch failed: ${response.status}`);
      }
      return response.arrayBuffer();
    } catch (error) {
      if (entry.status === 'pending') {
        entry.status = 'error';
      }
      entry.error = error.message;
      notifyListeners();
      throw error;
    }
  }
}
