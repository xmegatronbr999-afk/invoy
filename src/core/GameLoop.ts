/**
 * Fixed-cadence requestAnimationFrame loop with delta-time clamping.
 * `tick(dt, now)` receives seconds-since-last-frame (clamped to avoid spiral-of-
 * death after tab switches / breakpoints) and the high-res timestamp.
 */
export class GameLoop {
  private rafId = 0;
  private last = 0;
  private running = false;
  private readonly tick: (dt: number, now: number) => void;

  constructor(tick: (dt: number, now: number) => void) {
    this.tick = tick;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    try {
      this.tick(dt, now);
    } catch (err) {
      // Never let a per-frame exception kill the loop silently.
      // eslint-disable-next-line no-console
      console.error('[invoy:loop] tick error', err);
    }
    this.rafId = requestAnimationFrame(this.frame);
  };
}
