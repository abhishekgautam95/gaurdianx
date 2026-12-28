export type RealtimeEventType =
  | 'scan.created'
  | 'scan.deleted'
  | 'scans.cleared'
  | 'monitor.updated'
  | 'monitor.deleted'
  | 'policy.created'
  | 'policy.deleted'
  | 'alert.created'
  | 'alerts.cleared';

export interface RealtimeEvent {
  type: RealtimeEventType;
  timestamp: string;
  data?: Record<string, unknown>;
}

type Listener = (event: RealtimeEvent) => void;

const listeners = new Set<Listener>();

export function subscribeEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishEvent(type: RealtimeEventType, data?: Record<string, unknown>): void {
  if (listeners.size === 0) return;
  const event: RealtimeEvent = {
    type,
    timestamp: new Date().toISOString(),
    data,
  };
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Isolate failing subscribers so other streams stay healthy
    }
  }
}

export function getSubscriberCount(): number {
  return listeners.size;
}
