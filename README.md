# @radical-imaging/fhircast-client

Framework-agnostic **FHIRcast v3.0.0** + **FHIR R4 REST** client, extracted from the
`ohif-fhir-viewer` OHIF extension so the protocol logic can be reused outside
OHIF — and outside the browser.

- **Headless-safe core.** Importing the package touches no browser globals.
  `fetch` and `WebSocket` are injected (default to `globalThis`), so it runs in
  Node, workers, or SSR as well as the browser.
- **URL-params-shaped config.** No `window.location` reads — pass a plain object
  shaped like URL params; `iss` is expanded into hub/ws/FHIR URLs for you.
- **Pluggable auth.** A bearer string or `getToken()` callback is all the core
  needs. The full SMART-on-FHIR OAuth/PKCE flow lives behind the optional
  `./smart` subpath (browser-oriented).
- **Pluggable storage.** A tiny adapter interface with an in-memory default;
  register your own (e.g. minimongo via `./minimongo`) with a callback.
- **Plain ES6 + JSDoc.** No build step, zero required runtime dependencies.

## Install

```bash
npm install @radical-imaging/fhircast-client
# optional, only if you use the ./minimongo adapter:
npm install minimongo
# optional, for FHIRcast in Node (no global WebSocket on older runtimes):
npm install ws undici
```

## Quick start (browser)

```js
import { createContext, fromParams } from '@radical-imaging/fhircast-client';

// window may or may not be available — feed it a params-shaped object.
const params = Object.fromEntries(new URLSearchParams(location.search));

const ctx = createContext({
  ...fromParams(params),          // expands iss → fhirBaseUrl / hubUrl / wsUrl
  token: myBearerToken,           // or: getToken: async () => myBearerToken
});

const fhir = ctx.createFhirClient();
const studies = await fhir.searchImagingStudies(params.patient);

const cast = ctx.createFhircastClient();
cast.on('status', (s) => console.log('ws status', s));   // Closed | Opening | Open
cast.on('event', (e) => console.log('fhircast event', e.event['hub.event']));
await cast.subscribe({ events: ['patient-open', 'imagingstudy-open'] });
// ...later
await cast.unsubscribe();
```

## Headless (Node)

```js
import { createContext } from '@radical-imaging/fhircast-client';
import WebSocket from 'ws';            // inject a WebSocket impl

const ctx = createContext({
  hubUrl: 'http://localhost:3200/api/hub',
  wsUrl: 'ws://localhost:3200/bind',
  topic: 'patient-123',
  getToken: async () => readTokenFromVault(),
  fetch,                              // Node 18+ has a global fetch; or pass undici
  WebSocket,
});

const cast = ctx.createFhircastClient();
cast.on('event', handleEvent);
await cast.subscribe({ events: ['imagingstudy-open'] });
```

See [`examples/headless-smoke.mjs`](./examples/headless-smoke.mjs) for a runnable end-to-end example with mocked transports.

## Custom storage

`FhirClient` write-throughs cache fetched resources so you get a local FHIR
store for free. Swap the backing store with any object implementing the adapter:

```js
/** @type {import('@radical-imaging/fhircast-client').StorageAdapter} */
const storage = {
  upsert(type, resource) { /* your DB */ },
  get(type, id) { /* ... */ },
  find(type, query) { /* ... */ },
  remove(type, id) { /* ... */ },
};
const ctx = createContext({ ...cfg, storage });
```

minimongo adapter (optional):

```js
import minimongo from 'minimongo';
import { createMinimongoAdapter } from '@radical-imaging/fhircast-client/minimongo';

const db = new minimongo.MemoryDb();
const storage = await createMinimongoAdapter(db);
const ctx = createContext({ ...cfg, storage });
```

## SMART on FHIR (optional, browser)

```js
import { fromGetter } from '@radical-imaging/fhircast-client';
import { SmartAuthSession, fetchSmartConfiguration } from '@radical-imaging/fhircast-client/smart';

const session = new SmartAuthSession();                  // uses window.sessionStorage
const tokenProvider = fromGetter(() => session.getAccessToken());
const ctx = createContext({ ...cfg, tokenProvider });
```

`./smart` is the only entry point that requires browser redirect/storage
semantics; the core never imports it.

## React integration

The original OHIF hook becomes a thin wrapper over `FhircastClient` — see
[`examples/useFhircastSubscription.jsx`](./examples/useFhircastSubscription.jsx).

## Examples

All under [`examples/`](./examples):

| File | What it shows | Run |
|---|---|---|
| `headless-smoke.mjs` | Full subscribe→event→ACK→unsubscribe with mocked transports, no browser | `node examples/headless-smoke.mjs` |
| `cli.mjs` | Node command-line utility: `studies` (FHIR) + `listen` (live FHIRcast over `ws`) | `node examples/cli.mjs help` |
| `minimongo-storage.mjs` | Register the minimongo adapter; query the write-through FHIR cache | `npm i minimongo && node examples/minimongo-storage.mjs` |
| `browser.html` | Browser usage reading real URL params | serve the package root, open `examples/browser.html` |
| `smart-launch.html` | SMART-on-FHIR EHR launch via the `./smart` subpath | serve + open with `?iss=…&launch=…` |
| `useFhircastSubscription.jsx` | React hook wrapper for the OHIF extension | drop into the extension |

The two `.html` files use relative `../src` imports, so serve the package root
with any static server (e.g. `npx serve .`) and open them under `/examples/`.

## API surface

| Export | What |
|---|---|
| `createContext(options)` / `fromParams(params)` | config entry points |
| `FhirClient` | FHIR R4 REST (read/search/create, bearer, query-log, write-through cache) |
| `FhircastClient` | FHIRcast subscribe/unsubscribe + event emitter |
| `EventType`, `SubscriptionMode`, `WebSocketStatus`, `DEFAULT_*` | FHIRcast vocab + defaults |
| `InMemoryStore`, `StorageAdapter` (typedef) | storage |
| `staticToken`, `fromGetter`, `resolveTokenProvider` | auth providers |
| `subscribeToQueryLog`, `getQueryLog`, `clearQueryLog` | network log (UI optional) |
| `Emitter`, `generateEndpointId`, `resolveFetch`, `resolveWebSocket` | utilities |
| `./smart` | SMART OAuth/PKCE (browser) |
| `./minimongo` | minimongo storage adapter |

## Tests

```bash
npm test     # node --test, 32 tests, no browser required
```
