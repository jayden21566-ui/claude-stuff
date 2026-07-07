/**
 * In-process event bus. Engine services publish here; the SSE endpoint
 * relays events to connected dashboard clients.
 */

export type EventType =
  | "status"
  | "overview"
  | "opportunities"
  | "positions"
  | "orders"
  | "account"
  | "notification"
  | "scanner"
  | "news";

export interface BusEvent {
  type: EventType;
  payload: unknown;
  at: number;
}

type Listener = (event: BusEvent) => void;

class EventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(type: EventType, payload: unknown): void {
    const event: BusEvent = { type, payload, at: Date.now() };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // A broken subscriber must never take down the engine loop.
      }
    }
  }
}

// Survive Next.js HMR / route-module isolation by anchoring on globalThis.
const globalStore = globalThis as unknown as { __eventBus?: EventBus };
export const eventBus: EventBus = globalStore.__eventBus ?? new EventBus();
globalStore.__eventBus = eventBus;
