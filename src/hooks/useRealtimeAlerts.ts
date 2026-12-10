import { useEffect, useRef } from 'react';
import type { RealtimeAlertEvent, RealtimeMatchPatch } from '../shared/sportsData';

interface UseRealtimeAlertsOptions {
  enabled: boolean;
  onAlertEvent: (event: RealtimeAlertEvent) => void;
  onMatchPatch: (patch: RealtimeMatchPatch) => void;
}

export function useRealtimeAlerts({
  enabled,
  onAlertEvent,
  onMatchPatch,
}: UseRealtimeAlertsOptions) {
  const onAlertRef = useRef(onAlertEvent);
  onAlertRef.current = onAlertEvent;
  const onPatchRef = useRef(onMatchPatch);
  onPatchRef.current = onMatchPatch;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let sse: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let wsConnectTimeout: number | null = null;
    let attempt = 0;

    const handleIncomingJson = (raw: string) => {
      try {
        const msg = JSON.parse(raw) as {
          type?: string;
          event?: RealtimeAlertEvent;
          patch?: RealtimeMatchPatch;
        };
        if (msg.type === 'alert:live' && msg.event) {
          onPatchRef.current(msg.event.matchPatch);
          onAlertRef.current(msg.event);
        } else if (msg.type === 'match:patch' && msg.patch) {
          onPatchRef.current(msg.patch);
        }
      } catch {
        // Ignore malformed frames
      }
    };

    const closeSse = () => {
      if (sse) {
        sse.close();
        sse = null;
      }
    };

    const startSseFallback = () => {
      if (disposed || sse || typeof EventSource === 'undefined') return;
      try {
        const source = new EventSource('/api/alerts/stream');
        sse = source;
        source.addEventListener('alert', (e) => {
          handleIncomingJson((e as MessageEvent).data);
        });
        source.addEventListener('patch', (e) => {
          handleIncomingJson((e as MessageEvent).data);
        });
        source.onerror = () => {
          // EventSource natively retries on transient disconnect
        };
      } catch {
        sse = null;
      }
    };

    const scheduleWsReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      const delay = Math.min(15000, 1500 * Math.pow(1.6, attempt));
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, delay);
    };

    const connectWebSocket = () => {
      if (disposed) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${window.location.host}/ws/alerts`);
        ws = socket;

        if (wsConnectTimeout !== null) {
          window.clearTimeout(wsConnectTimeout);
        }
        wsConnectTimeout = window.setTimeout(() => {
          if (socket.readyState !== WebSocket.OPEN) {
            startSseFallback();
          }
        }, 2500);

        socket.onopen = () => {
          attempt = 0;
          if (wsConnectTimeout !== null) {
            window.clearTimeout(wsConnectTimeout);
            wsConnectTimeout = null;
          }
          // WebSocket is primary real-time channel; stop fallback SSE to avoid duplicate work
          closeSse();
        };

        socket.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            handleIncomingJson(ev.data);
          }
        };

        socket.onerror = () => {
          startSseFallback();
        };

        socket.onclose = () => {
          ws = null;
          if (wsConnectTimeout !== null) {
            window.clearTimeout(wsConnectTimeout);
            wsConnectTimeout = null;
          }
          if (!disposed) {
            startSseFallback();
            scheduleWsReconnect();
          }
        };
      } catch {
        startSseFallback();
        scheduleWsReconnect();
      }
    };

    connectWebSocket();

    const onOnline = () => {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        connectWebSocket();
      }
    };
    window.addEventListener('online', onOnline);

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsConnectTimeout !== null) window.clearTimeout(wsConnectTimeout);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
      closeSse();
    };
  }, [enabled]);
}
