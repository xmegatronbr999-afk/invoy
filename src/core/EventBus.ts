import type { CoreEvents, EventName } from './events';

type Handler<K extends EventName> = (payload: CoreEvents[K]) => void;
type AnyHandler = (payload: never) => void;

/**
 * Minimal typed publish/subscribe bus. Used to decouple input, UI, perf and
 * scene systems without hard references between them.
 */
export class EventBus {
  private handlers = new Map<EventName, Set<AnyHandler>>();

  on<K extends EventName>(event: K, handler: Handler<K>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set<AnyHandler>();
      this.handlers.set(event, set);
    }
    set.add(handler as AnyHandler);
    return () => this.off(event, handler);
  }

  once<K extends EventName>(event: K, handler: Handler<K>): () => void {
    const off = this.on(event, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off<K extends EventName>(event: K, handler: Handler<K>): void {
    this.handlers.get(event)?.delete(handler as AnyHandler);
  }

  emit<K extends EventName>(event: K, payload: CoreEvents[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    // copy to allow handlers to unsubscribe during dispatch
    for (const handler of [...set]) {
      try {
        (handler as Handler<K>)(payload);
      } catch (err) {
        // a faulty listener must not break the dispatch loop
        // eslint-disable-next-line no-console
        console.error(`[invoy:bus] handler for "${String(event)}" threw`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
