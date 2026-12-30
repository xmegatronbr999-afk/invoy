/**
 * Generic async resource cache with reference counting, in-flight deduplication
 * and disposal.
 *
 * Pure / framework-free so it can be unit-tested without WebGL. The engine uses
 * it for textures, GLTF scenes and any other expensive asset, keyed by URL.
 */
export interface CachedResource<T> {
  value: T;
  refs: number;
  dispose?: () => void;
}

export class ResourceManager {
  private cache = new Map<string, CachedResource<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();

  get size(): number {
    return this.cache.size;
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  get<T>(key: string): T | undefined {
    return this.cache.get(key)?.value as T | undefined;
  }

  /**
   * Load a resource by key. Concurrent calls for the same key share a single
   * in-flight promise; cached calls return the existing value and increment the
   * reference count.
   */
  async load<T>(
    key: string,
    loader: () => Promise<T>,
    dispose?: (value: T) => void,
  ): Promise<T> {
    const hit = this.cache.get(key);
    if (hit) {
      hit.refs += 1;
      return hit.value as T;
    }

    const pending = this.inflight.get(key);
    if (pending) {
      const value = (await pending) as T;
      // The first caller creates the cache entry with refs = 1; this caller
      // adds its own reference (unless it was released in the meantime).
      const entry = this.cache.get(key);
      if (entry) entry.refs += 1;
      return value;
    }

    const promise = (async () => {
      const value = await loader();
      this.cache.set(key, {
        value,
        refs: 1,
        dispose: dispose ? () => dispose(value) : undefined,
      });
      return value;
    })();

    this.inflight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Decrement a key's reference count; dispose + evict at zero. */
  release(key: string): void {
    const hit = this.cache.get(key);
    if (!hit) return;
    hit.refs -= 1;
    if (hit.refs <= 0) {
      try {
        hit.dispose?.();
      } catch {
        /* disposal errors must not break the engine */
      }
      this.cache.delete(key);
    }
  }

  /** Release every resource (e.g. on scene teardown). */
  releaseAll(): void {
    for (const key of [...this.cache.keys()]) this.release(key);
  }

  keys(): string[] {
    return [...this.cache.keys()];
  }
}
