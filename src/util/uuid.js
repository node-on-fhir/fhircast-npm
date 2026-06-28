/**
 * Generate a UUID-shaped endpoint id for the FHIRcast channel.
 *
 * Ported verbatim from `useFhircastSubscription.ts` `generateEndpointId`.
 * Uses `crypto.randomUUID` when available (browser + Node 16.7+), with a
 * Math.random fallback for older runtimes.
 *
 * @returns {string}
 */
export function generateEndpointId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
