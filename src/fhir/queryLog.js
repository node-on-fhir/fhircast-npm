/**
 * Network query log — ported from the module-level log in the original
 * `fhirClient.js`. The OHIF `FhirConfigPanel` subscribes to this to render a
 * live list of FHIR requests; keeping it here preserves that capability for any
 * consumer (UI optional).
 */
let _queryLog = [];
let _listeners = [];

export function notifyListeners() {
  const snapshot = [..._queryLog];
  _listeners.forEach((fn) => fn(snapshot));
}

/**
 * @param {(log: object[]) => void} listener
 * @returns {() => void} unsubscribe
 */
export function subscribeToQueryLog(listener) {
  _listeners.push(listener);
  return () => {
    _listeners = _listeners.filter((fn) => fn !== listener);
  };
}

export function getQueryLog() {
  return [..._queryLog];
}

export function clearQueryLog() {
  _queryLog = [];
  notifyListeners();
}

/** @param {object} entry */
export function addLogEntry(entry) {
  _queryLog.push(entry);
  notifyListeners();
}
