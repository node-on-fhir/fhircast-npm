/**
 * Example: the OHIF extension's `useFhircastSubscription` hook re-implemented as
 * a thin React wrapper over the library's `FhircastClient`.
 *
 * This replaces ~270 lines of protocol logic in the original hook with state
 * mirroring. The form-encoded hub POST, binding wait, auto-ACK, reconnect, and
 * unsubscribe all live in the library now. Drop this into the extension and the
 * panels (`SubscribeForm`, `EventsList`, status dot) keep working unchanged —
 * the returned shape `{ wsStatus, receivedEvents, subscribe, unsubscribe }` is
 * identical to the original.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { FhircastClient } from '@radical-imaging/fhircast-client';

export function useFhircastSubscription() {
  const [wsStatus, setWsStatus] = useState('Closed');
  const [receivedEvents, setReceivedEvents] = useState([]);
  const clientRef = useRef(null);

  // Tear down on unmount (matches the original cleanup effect).
  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const subscribe = useCallback(async (params) => {
    // params: { hubUrl, wsUrl, topic, events, secret?, lease?, serverWsUrl?, authToken? }
    clientRef.current?.dispose();

    const client = new FhircastClient({
      hubUrl: params.hubUrl,
      wsUrl: params.wsUrl,
      topic: params.topic,
      events: params.events,
      secret: params.secret,
      lease: params.lease,
      serverWsUrl: params.serverWsUrl,
      token: params.authToken, // bearer from SMART flow / config
    });
    clientRef.current = client;

    client.on('status', setWsStatus);
    client.on('event', (event) => setReceivedEvents((prev) => [event, ...prev]));

    await client.subscribe();
  }, []);

  const unsubscribe = useCallback(async () => {
    await clientRef.current?.unsubscribe();
  }, []);

  return { wsStatus, receivedEvents, subscribe, unsubscribe };
}
