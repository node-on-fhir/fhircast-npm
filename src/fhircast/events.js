/**
 * FHIRcast vocabulary — ported from the extension's `types.ts`.
 * Plain ES6 frozen objects (no TypeScript enums).
 */

/** Hub subscription request parameter names (form-encoded POST body). */
export const SubscriptionParams = Object.freeze({
  callback: 'hub.callback',
  mode: 'hub.mode',
  events: 'hub.events',
  secret: 'hub.secret',
  topic: 'hub.topic',
  lease: 'hub.lease_seconds',
  channelType: 'hub.channel.type',
  channelEndpoint: 'hub.channel.endpoint',
});

export const SubscriptionMode = Object.freeze({
  subscribe: 'subscribe',
  unsubscribe: 'unsubscribe',
});

/** FHIRcast v3.0.0 event types. */
export const EventType = Object.freeze({
  PatientOpen: 'patient-open',
  PatientClose: 'patient-close',
  ImagingStudyOpen: 'imagingstudy-open',
  ImagingStudyClose: 'imagingstudy-close',
  EncounterOpen: 'encounter-open',
  EncounterClose: 'encounter-close',
  DiagnosticReportOpen: 'diagnosticreport-open',
  DiagnosticReportClose: 'diagnosticreport-close',
  PatientUpdate: 'patient-update',
  ImagingStudyUpdate: 'imagingstudy-update',
  EncounterUpdate: 'encounter-update',
  DiagnosticReportUpdate: 'diagnosticreport-update',
  DiagnosticReportSelect: 'diagnosticreport-select',
  SyncError: 'syncerror',
  LogoutUser: 'userlogout',
  HibernateUser: 'userhibernate',
});

export const WebSocketStatus = Object.freeze({
  Closed: 'Closed',
  Opening: 'Opening',
  Open: 'Open',
});

/**
 * @typedef {Object} ReceivedEvent
 * @property {string} id
 * @property {string} timestamp
 * @property {{ 'hub.topic'?: string, 'hub.event'?: string, [k: string]: unknown }} event
 */
