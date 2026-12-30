/**
 * Optional GPU-frame-time measurement via EXT_disjoint_timer_query_webgl2.
 *
 * WebGL does not expose GPU time directly; this extension lets us wrap a frame's
 * draw calls in a TIME_ELAPSED query. Results are not available immediately, so
 * we keep a small backlog and read them a few frames later. If the extension is
 * absent (common on mobile), `available` is false and gpuMs stays null — the UI
 * reports "N/A" honestly rather than faking a number.
 */
export class GpuTimer {
  readonly available: boolean;
  private gl: WebGL2RenderingContext;
  private ext: any;
  private pending: WebGLQuery[] = [];
  private lastMs: number | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.available = !!this.ext;
  }

  begin(): void {
    if (!this.available) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.currentQuery = q;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
  }

  end(): void {
    if (!this.available) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    // The most recently started query is now complete-ish; stash for polling.
    const q = this.currentQuery;
    if (q) this.pending.push(q);
    this.currentQuery = null;
  }

  private currentQuery: WebGLQuery | null = null;

  /** Poll completed queries and return the latest available GPU time in ms. */
  poll(): number | null {
    if (!this.available) return null;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    if (disjoint) {
      for (const q of this.pending) gl.deleteQuery(q);
      this.pending = [];
      return null;
    }
    while (this.pending.length) {
      const q = this.pending[0];
      const ready = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      if (!ready) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      gl.deleteQuery(q);
      this.pending.shift();
      this.lastMs = ns / 1e6;
    }
    return this.lastMs;
  }
}
