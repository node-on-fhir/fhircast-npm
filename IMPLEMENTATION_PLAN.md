# Plan: Extract `ohif-fhir-viewer` FHIRcast + FHIR logic into a standalone npm library

## Context

The team has spent ~2 months building an OHIF extension (`demo/Viewers/extensions/ohif-fhir-viewer`) that implements **FHIRcast v3.0.0** plus a FHIR REST data source. Other projects want this capability, but upstreaming features via PRs into third-party libraries is painful. The decision is to **extract the framework-agnostic FHIRcast + FHIR API logic into a standalone, reusable npm library**, then have the OHIF extension consume it. This keeps OHIF-specific glue in the extension while letting non-OHIF (and potentially non-browser) consumers reuse the protocol code.

The pure-protocol code is already cleanly separable from React/OHIF. Today it is entangled with React hooks, OHIF's `DicomMetadataStore`, and browser globals (`window`, `sessionStorage`, `WebSocket`, `fetch`, `crypto`).

### Decisions locked with the user
- **Auth:** Pluggable token provider. Core accepts a bearer string or `getToken()` callback. The full SMART-on-FHIR OAuth/PKCE flow ships as an **optional browser-only subpath export**, not part of headless-safe core.
- **Scope:** Library = **FHIR REST client + auth + FHIRcast subscribe/events + pluggable storage**. `dicomLoader.js` (dcmjs) and `fhirToOhif.js` (OHIF mapping) **stay in the extension**.
- **Language:** **Plain ES6 JS modules + JSDoc** types (optional hand-written `.d.ts`). No TS transpile step.
- **Storage:** Small **adapter interface** + **in-memory default**; consumers register their own via callback. **minimongo is an optional adapter**, not a core dependency.

## Source map (what gets extracted, from where)

| Library piece | Extracted from | Coupling to strip |
|---|---|---|
| `FhirClient` (REST GET/POST, bearer, query-log) | `src/FhirDataSource/fhirClient.js` (already OHIF-free) | Replace direct `window.fetch` with injected transport |
| `FhircastClient` (subscribe/unsubscribe, WS, reconnect, ACK, emitter) | pure logic inside `src/Panels/fhircast/useFhircastSubscription.ts` (`postToHub` L31-63, `subscribe` L91-217, `unsubscribe` L219-270, reconnect L180-208, ACK L172-174) | Remove React `useState/useRef/useEffect`; emit events instead |
| Event types / constants | `src/Panels/fhircast/types.ts` (`EventType` L17-34, `ReceivedEvent` L52-60), `constants.ts` | None — already pure |
| `generateEndpointId` / uuid | `useFhircastSubscription.ts` L19-29 | None |
| Token provider + optional SMART submodule | `src/FhirDataSource/smartAuth.js` (PKCE L47-57, discovery L8-43, exchange L97-145, token store L169-198) | Inject storage for `sessionStorage`; redirect stays browser-only |
| Storage adapter + in-memory default | new; mirrors module `_store` Maps/Sets in `index.js` L49-55 | New abstraction |

**Stays in the OHIF extension (consumes the library):** `index.js` (`IWebApiDataSource`, `DicomMetadataStore` integration), `fhirToOhif.js`, `dicomLoader.js`, all panels/UI, and a thin React hook wrapper around `FhircastClient`.

## Proposed library

Working package name: **`@radical-imaging/fhircast-client`** (placeholder — confirm at publish time). Plain ES6, `"type": "module"`, subpath `exports` map, zero required runtime deps.

```
fhircast-npm-lib/
├── package.json            # type:module; exports: ".", "./smart", "./minimongo"
├── src/
│   ├── index.js            # public barrel (core, headless-safe)
│   ├── config.js           # createContext({...}) + fromParams(obj) — the "URL-params-shaped object" entry
│   ├── transport.js        # injectable fetch + WebSocket; default to globalThis.* when present
│   ├── fhir/
│   │   ├── FhirClient.js   # ctor(baseUrl, { token|getToken, fetch, storage }); read/search/create; query-log emitter
│   │   └── resources.js    # fetchPatient / fetchImagingStudies / fetchImagingStudyById / fetchDocumentReferences / createDocumentReference (verbatim from fhirClient.js, transport-injected)
│   ├── fhircast/
│   │   ├── FhircastClient.js  # subscribe/unsubscribe, WS lifecycle, reconnect backoff, ACK; extends Emitter
│   │   ├── events.js          # EventType map (from types.ts L17-34)
│   │   └── constants.js       # DEFAULT_SECRET/LEASE/channel type (from constants.ts)
│   ├── auth/
│   │   ├── tokenProvider.js   # staticToken(str), fromGetter(async fn) -> { getToken() }
│   │   └── smart/             # SUBPATH "./smart" — browser-only: PKCE, discovery, exchange (ported smartAuth.js)
│   ├── store/
│   │   ├── StorageAdapter.js  # JSDoc @typedef of the interface + InMemoryStore default
│   │   └── minimongoAdapter.js# SUBPATH "./minimongo" — optional; wraps minimongo collections
│   └── util/
│       ├── emitter.js         # tiny EventEmitter (on/off/emit)
│       └── uuid.js            # generateEndpointId (crypto.randomUUID + fallback)
└── test/                      # node test runner; mock fetch + mock WebSocket
```

### Key API shapes

**Config / "URL-params-shaped object" (the headless entry point):**
```js
import { createContext, fromParams } from '@radical-imaging/fhircast-client';

// Browser: const params = Object.fromEntries(new URLSearchParams(location.search));
// Headless: const params = { iss, launch, patient, hubUrl, wsUrl, topic };
const ctx = createContext({
  ...fromParams(params),        // derives fhirBaseUrl/hubUrl/wsUrl from iss like FhirCastPanel.tsx L14-30
  token: '...' /* or */ getToken: async () => '...',
  fetch,                        // optional inject; defaults to globalThis.fetch
  WebSocket,                    // optional inject; defaults to globalThis.WebSocket
  storage,                      // optional; defaults to new InMemoryStore()
});
```

**FhircastClient (replaces the hook's protocol core):**
```js
const cast = new FhircastClient({ hubUrl, wsUrl, topic, events, getToken, WebSocket });
cast.on('status', s => {});          // 'Closed'|'Opening'|'Open'
cast.on('event', receivedEvent => {});// ReceivedEvent (after auto-ACK)
cast.on('error', err => {});
await cast.subscribe();
await cast.unsubscribe();
```
Preserves existing behavior: form-encoded `postToHub`, binding-confirmation wait, auto-ACK within 10s, exponential reconnect backoff (`min(1000*2^(n-1), 4000)`, 3 attempts).

**Storage adapter (the consumer callback):**
```js
/** @typedef {Object} StorageAdapter
 *  @property {(type, resource) => void|Promise} upsert
 *  @property {(type, id) => any}                get
 *  @property {(type, query) => any[]}           find
 *  @property {(type, id) => void}               remove */
```
`InMemoryStore` = `Map<resourceType, Map<id, resource>>` default. `FhirClient` optionally writes fetched resources through `storage.upsert(...)` so consumers get a local FHIR cache for free; minimongo adapter gives Mongo-style queries when registered.

## Implementation phases

1. **Scaffold package** — `package.json` (type:module, exports, JSDoc tooling), `emitter.js`, `uuid.js`, `transport.js` with `globalThis` defaults + injection. (TDD: emitter + transport-default-vs-inject.)
2. **FHIR REST** — port `fhirClient.js` → `fhir/FhirClient.js` + `resources.js`, transport-injected, query-log emitter retained. Tests with mock fetch covering Patient/ImagingStudy/DocumentReference + bearer header + error path.
3. **Storage** — `StorageAdapter` typedef, `InMemoryStore`, optional `minimongoAdapter`. Wire `FhirClient` optional write-through. Tests for upsert/get/find/remove + override.
4. **FHIRcast** — extract pure logic from `useFhircastSubscription.ts` into `FhircastClient` (emitter-based). Tests with a mock WebSocket asserting subscribe POST body, binding resolve, ACK reply, reconnect schedule, unsubscribe.
5. **Auth** — `tokenProvider.js` (static + getter). Port `smartAuth.js` into `./smart` subpath with injected storage for the session-state/token pieces; keep redirect/`window.location` strictly in that browser-only module.
6. **Refactor the extension to consume the library** — replace imports in `src/FhirDataSource/fhirClient.js`/`smartAuth.js` usage and `index.js`; rewrite `useFhircastSubscription.ts` as a thin React wrapper that instantiates `FhircastClient` and mirrors `status`/`receivedEvents` into `useState`. `fhirToOhif.js`, `dicomLoader.js`, panels unchanged. Add the package to the workspace and `yarn install` per CLAUDE.md.
7. **Docs** — README with browser + headless (Node) usage examples, storage-adapter recipe, and SMART subpath note.

## Files to create vs modify
- **Create:** entire `fhircast-npm-lib/` package (above).
- **Modify (extension, consume lib):** `src/Panels/fhircast/useFhircastSubscription.ts` (becomes wrapper), `src/FhirDataSource/index.js` + `fhirClient.js` + `smartAuth.js` (import from lib), extension `package.json` (add dep), Viewers root workspace.
- **Unchanged:** `fhirToOhif.js`, `dicomLoader.js`, all `Panels/*.tsx` UI, `constants.ts`/`types.ts` (lib re-exports them; extension can import from lib).

## Verification
- **Library unit tests** (`node --test`): mock `fetch` for FHIR REST (headers, base URL, error path, write-through to InMemoryStore); mock `WebSocket` for FHIRcast (subscribe form body, binding resolve, auto-ACK `{id,status:'200'}`, reconnect backoff timing, unsubscribe best-effort POST). Run with no browser globals present to prove headless-safety; assert `./smart` is the only module that touches `window`.
- **Integration against local hub** at `http://localhost:3200` (hub `…/api/hub`, ws `…/bind`): subscribe to `patient-open`/`imagingstudy-open`, drive an event, assert `'event'` emission + ACK on the wire.
- **OHIF parity (end-to-end):** run the dev server per CLAUDE.md (`cd Viewers/platform/app` → webpack pwa config), open the FHIRcast panel, confirm subscribe/unsubscribe, live event list, WS status dot, and ImagingStudy context extraction behave identically to pre-refactor.
- **Headless smoke:** a tiny Node script importing core (no `./smart`) that subscribes via an injected `ws` package and logs events — proves the "window may not be available" requirement.
