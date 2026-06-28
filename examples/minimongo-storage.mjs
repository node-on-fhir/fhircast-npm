/**
 * Example: register a minimongo-backed FHIR store via the optional adapter.
 *
 *   npm install minimongo
 *   node examples/minimongo-storage.mjs
 *
 * Fetched resources are written through to minimongo automatically, so you get a
 * queryable local FHIR cache. Uses a mock fetch so it runs without a server.
 */
import { createContext, fromParams } from '../src/index.js';
import { createMinimongoAdapter } from '../src/store/minimongoAdapter.js';

let minimongo;
try {
  minimongo = (await import('minimongo')).default;
} catch {
  console.error('This example requires minimongo:  npm install minimongo');
  process.exit(1);
}

// --- mock FHIR server: a Patient and a 2-entry ImagingStudy bundle ---
function mockFetch() {
  return async (url) => {
    const body = url.includes('/Patient/')
      ? { resourceType: 'Patient', id: 'p1', name: [{ family: 'Doe', given: ['Jane'] }] }
      : {
          resourceType: 'Bundle',
          entry: [
            { resource: { resourceType: 'ImagingStudy', id: 's1', status: 'available' } },
            { resource: { resourceType: 'ImagingStudy', id: 's2', status: 'registered' } },
          ],
        };
    return { ok: true, status: 200, statusText: 'OK', json: async () => body, text: async () => '' };
  };
}

const db = new minimongo.MemoryDb();
const storage = await createMinimongoAdapter(db);

const ctx = createContext({
  ...fromParams({ iss: 'http://localhost:3200', patient: 'p1' }),
  token: 'demo-token',
  fetch: mockFetch(),
  storage,
});

const fhir = ctx.createFhirClient();

await fhir.readPatient('p1');
await fhir.searchImagingStudies('p1');

// Everything fetched is now in minimongo — query it back.
const patients = await storage.find('Patient');
const available = await storage.find('ImagingStudy', { status: 'available' });

console.log('cached patients:', patients.map((p) => `${p.id} (${p.name[0].family})`));
console.log('available studies:', available.map((s) => s.id));
console.log('one study by id:', (await storage.get('ImagingStudy', 's2')).status);
