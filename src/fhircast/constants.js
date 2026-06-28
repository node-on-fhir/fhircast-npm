import { EventType } from './events.js';

/**
 * Defaults — ported from the extension's `constants.ts`. Fallback hub/WS URLs
 * are only used when no `iss`-derived configuration is supplied (see
 * `fromParams` in config.js).
 */
export const DEFAULT_HUB_URL = 'http://localhost:3200/api/hub';
export const DEFAULT_WS_URL = 'ws://localhost:3200/bind';
export const DEFAULT_TOPIC = 'DrXRay';
export const DEFAULT_SECRET = 'secret';
export const DEFAULT_LEASE = 999;
export const WEBSOCKET_CHANNEL_TYPE = 'websocket';
export const MAX_RECONNECT_ATTEMPTS = 3;

export const DEFAULT_SELECTED_EVENTS = [
  EventType.PatientOpen,
  EventType.PatientClose,
  EventType.ImagingStudyOpen,
  EventType.ImagingStudyClose,
];

export const EVENT_OPTIONS = Object.values(EventType).map((value) => ({
  value,
  label: value,
}));
