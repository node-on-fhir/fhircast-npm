#!/usr/bin/env node
/**
 * fhircast-cli — a small command-line utility built on the library.
 *
 * Proves the package is usable headlessly from Node: it fetches FHIR over the
 * global `fetch` and (for `listen`) opens a real FHIRcast WebSocket via the
 * `ws` package.
 *
 * Usage:
 *   node examples/cli.mjs studies --iss http://localhost:3200 --patient DrXRay [--token TOK]
 *   node examples/cli.mjs listen  --hub http://localhost:3200/api/hub \
 *                                 --ws ws://localhost:3200/bind \
 *                                 --topic DrXRay \
 *                                 --events patient-open,imagingstudy-open [--token TOK]
 *
 * Flags also accept env fallbacks: FHIR_ISS, FHIR_PATIENT, FHIR_TOKEN,
 * FHIRCAST_HUB, FHIRCAST_WS, FHIRCAST_TOPIC, FHIRCAST_EVENTS.
 *
 *   npm install ws        # required for `listen`
 */
import { createContext, fromParams, DEFAULT_SELECTED_EVENTS } from '../src/index.js';

// --- tiny arg parser: `--flag value` and `--bool` ---
function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return { command, flags };
}

function usage(msg) {
  if (msg) console.error('error: ' + msg + '\n');
  console.error(
    [
      'fhircast-cli',
      '',
      '  studies  --iss <url> --patient <id> [--token <tok>]',
      '  listen   --hub <url> --ws <url> --topic <id> [--events a,b] [--token <tok>]',
    ].join('\n')
  );
  process.exit(msg ? 1 : 0);
}

async function runStudies(flags) {
  const iss = flags.iss || process.env.FHIR_ISS;
  const patient = flags.patient || process.env.FHIR_PATIENT;
  const token = flags.token || process.env.FHIR_TOKEN;
  if (!iss || !patient) usage('studies needs --iss and --patient');

  const ctx = createContext({ ...fromParams({ iss, patient }), token });
  const fhir = ctx.createFhirClient();

  const bundle = await fhir.searchImagingStudies(patient);
  const entries = bundle.entry || [];
  console.log(`${entries.length} ImagingStudy resource(s) for patient ${patient}:`);
  for (const { resource: s } of entries) {
    const modalities = (s.modality || []).map((m) => m.code).join(',') || '-';
    console.log(`  ${s.id}  status=${s.status || '-'}  modalities=${modalities}  series=${s.numberOfSeries ?? '-'}`);
  }
}

async function runListen(flags) {
  const token = flags.token || process.env.FHIR_TOKEN;
  const hubUrl = flags.hub || process.env.FHIRCAST_HUB;
  const wsUrl = flags.ws || process.env.FHIRCAST_WS;
  const topic = flags.topic || process.env.FHIRCAST_TOPIC;
  if (!hubUrl || !wsUrl || !topic) usage('listen needs --hub, --ws and --topic');

  const eventsArg = flags.events || process.env.FHIRCAST_EVENTS;
  const events = eventsArg ? eventsArg.split(',') : DEFAULT_SELECTED_EVENTS;

  let WebSocket;
  try {
    WebSocket = (await import('ws')).default;
  } catch {
    usage('`listen` needs a WebSocket impl:  npm install ws');
  }

  const ctx = createContext({ hubUrl, wsUrl, topic, token, WebSocket });
  const cast = ctx.createFhircastClient();

  cast.on('status', (s) => console.error(`[status] ${s}`));
  cast.on('reconnecting', ({ attempt, delay }) => console.error(`[reconnecting] attempt ${attempt} in ${delay}ms`));
  cast.on('error', (err) => console.error(`[error] ${err?.message || err}`));
  cast.on('event', (e) => {
    const type = e.event['hub.event'] || '(unknown)';
    console.log(JSON.stringify({ at: e.timestamp, id: e.id, type, event: e.event }));
  });

  console.error(`Subscribing to ${topic} for [${events.join(', ')}] …  (Ctrl-C to stop)`);
  await cast.subscribe({ events });

  // Clean shutdown on Ctrl-C.
  const shutdown = async () => {
    console.error('\nUnsubscribing…');
    try {
      await cast.unsubscribe();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const { command, flags } = parseArgs(process.argv.slice(2));

try {
  switch (command) {
    case 'studies':
      await runStudies(flags);
      break;
    case 'listen':
      await runListen(flags);
      break;
    case 'help':
    case undefined:
      usage();
      break;
    default:
      usage(`unknown command: ${command}`);
  }
} catch (err) {
  console.error('failed:', err.message);
  process.exit(1);
}
