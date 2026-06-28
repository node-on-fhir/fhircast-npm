import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FhirClient } from '../src/fhir/FhirClient.js';
import { InMemoryStore } from '../src/store/StorageAdapter.js';
import { clearQueryLog, getQueryLog } from '../src/fhir/queryLog.js';
import { mockFetch, mockResponse } from './helpers/mocks.js';

test('readPatient hits the right URL with bearer header and caches', async () => {
  clearQueryLog();
  const storage = new InMemoryStore();
  const fetchFn = mockFetch(() =>
    mockResponse({ json: { resourceType: 'Patient', id: 'p1', name: [{ family: 'Doe' }] } })
  );
  const client = new FhirClient('https://host/baseR4/', { fetch: fetchFn, token: 'abc', storage });

  const patient = await client.readPatient('p1');

  assert.equal(patient.id, 'p1');
  assert.equal(fetchFn.calls[0].url, 'https://host/baseR4/Patient/p1');
  assert.equal(fetchFn.calls[0].init.headers.Authorization, 'Bearer abc');
  assert.equal(fetchFn.calls[0].init.headers.Accept, 'application/fhir+json');
  // write-through cache
  assert.equal(storage.get('Patient', 'p1').name[0].family, 'Doe');
  // query log recorded with final status
  assert.equal(getQueryLog().at(-1).status, 200);
});

test('searchImagingStudies caches every bundle entry', async () => {
  const storage = new InMemoryStore();
  const bundle = {
    resourceType: 'Bundle',
    entry: [
      { resource: { resourceType: 'ImagingStudy', id: 's1' } },
      { resource: { resourceType: 'ImagingStudy', id: 's2' } },
    ],
  };
  const client = new FhirClient('https://host/baseR4', {
    fetch: mockFetch(() => mockResponse({ json: bundle })),
    storage,
  });

  await client.searchImagingStudies('p1');
  assert.equal(storage.find('ImagingStudy').length, 2);
});

test('uses getToken provider (async refresh) for the header', async () => {
  let calls = 0;
  const fetchFn = mockFetch(() => mockResponse({ json: { resourceType: 'Patient', id: 'p1' } }));
  const client = new FhirClient('https://host/baseR4', {
    fetch: fetchFn,
    getToken: async () => `tok-${++calls}`,
  });
  await client.readPatient('p1');
  assert.equal(fetchFn.calls[0].init.headers.Authorization, 'Bearer tok-1');
});

test('omits Authorization when no token configured', async () => {
  const fetchFn = mockFetch(() => mockResponse({ json: { resourceType: 'Patient', id: 'p1' } }));
  const client = new FhirClient('https://host/baseR4', { fetch: fetchFn });
  await client.readPatient('p1');
  assert.equal(fetchFn.calls[0].init.headers.Authorization, undefined);
});

test('throws on non-ok response and logs the error', async () => {
  clearQueryLog();
  const client = new FhirClient('https://host/baseR4', {
    fetch: mockFetch(() => mockResponse({ ok: false, status: 404, text: 'not found' })),
  });
  await assert.rejects(() => client.readPatient('missing'), /FHIR request failed: 404 not found/);
  assert.equal(getQueryLog().at(-1).status, 404);
  // The catch block overwrites entry.error with the full thrown message (matches
  // the original extension's fhirClient.js behavior).
  assert.equal(getQueryLog().at(-1).error, 'FHIR request failed: 404 not found');
});

test('createDocumentReference POSTs with fhir+json content type', async () => {
  const fetchFn = mockFetch(() => mockResponse({ json: { resourceType: 'DocumentReference', id: 'd1' } }));
  const client = new FhirClient('https://host/baseR4', { fetch: fetchFn, token: 'abc' });
  await client.createDocumentReference({ resourceType: 'DocumentReference' });
  const { url, init } = fetchFn.calls[0];
  assert.equal(url, 'https://host/baseR4/DocumentReference');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/fhir+json');
  assert.equal(init.headers.Authorization, 'Bearer abc');
});

test('searchDocumentReferences appends related ImagingStudy filter', async () => {
  const fetchFn = mockFetch(() => mockResponse({ json: { resourceType: 'Bundle', entry: [] } }));
  const client = new FhirClient('https://host/baseR4', { fetch: fetchFn });
  await client.searchDocumentReferences({ patientId: 'p1', imagingStudyId: 's9' });
  assert.match(fetchFn.calls[0].url, /\/DocumentReference\?patient=p1&type=http:\/\/loinc\.org\|18748-4&related=ImagingStudy\/s9$/);
});
