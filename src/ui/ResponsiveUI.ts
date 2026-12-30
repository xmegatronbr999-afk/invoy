import type { DiagnosticReport } from '../diagnostics/SelfTest';
import type { PerfMetrics } from '../perf/PerformanceMonitor';
import type { QualityProfile, QualityTier } from '../device/types';
import { DiagnosticsPanel } from './DiagnosticsPanel';

export type QualitySelection = QualityTier | 'auto';

export interface ResponsiveUICallbacks {
  onQualitySelect: (selection: QualitySelection) => void;
}

/**
 * Builds and drives the DOM overlay: HUD (perf), quality selector, diagnostics
 * panel, loading overlay, orientation warning and the transient hint.
 *
 * Everything is pointer-events:none except interactive controls, so the 3D
 * canvas stays fully touchable. The layout is responsive via CSS and safe-area
 * insets for notched phones.
 */
export class ResponsiveUI {
  private root: HTMLElement;
  private perfEl: HTMLElement;
  private qualityEl: HTMLElement;
  private qualityStatusEl: HTMLElement;
  private diagnostics: DiagnosticsPanel;
  private loadingEl: HTMLElement;
  private loadingDetailEl: HTMLElement;
  private orientationEl: HTMLElement;
  private hintEl: HTMLElement;
  private hintTimer = 0;

  private buttons = new Map<QualitySelection, HTMLButtonElement>();

  constructor(root: HTMLElement, callbacks: ResponsiveUICallbacks) {
    this.root = root;

    // --- Perf HUD ---
    this.perfEl = el('div', 'panel');
    this.perfEl.id = 'hud-perf';
    this.perfEl.innerHTML = `<div class="panel__title">Desempenho</div>`;
    root.appendChild(this.perfEl);

    // --- Quality selector ---
    this.qualityEl = el('div', 'panel');
    this.qualityEl.id = 'hud-quality';
    const qbuttons = el('div', 'qbuttons');
    (['auto', 'low', 'medium', 'high', 'ultra'] as QualitySelection[]).forEach((tier) => {
      const b = document.createElement('button');
      b.textContent = tier === 'auto' ? 'Auto' : tier[0].toUpperCase() + tier.slice(1);
      b.addEventListener('click', () => callbacks.onQualitySelect(tier));
      this.buttons.set(tier, b);
      qbuttons.appendChild(b);
    });
    this.qualityStatusEl = el('div', 'qstatus');
    this.qualityEl.appendChild(qbuttons);
    this.qualityEl.appendChild(this.qualityStatusEl);
    root.appendChild(this.qualityEl);

    // --- Diagnostics ---
    const diagRoot = el('div', 'panel');
    diagRoot.id = 'diagnostics';
    root.appendChild(diagRoot);
    this.diagnostics = new DiagnosticsPanel(diagRoot);

    const diagToggle = document.createElement('button');
    diagToggle.id = 'diag-toggle';
    diagToggle.textContent = 'Diagnóstico';
    diagToggle.addEventListener('click', () => diagRoot.classList.toggle('visible'));
    root.appendChild(diagToggle);

    // --- Hint ---
    this.hintEl = el('div');
    this.hintEl.id = 'hint';
    this.hintEl.className = 'hidden';
    root.appendChild(this.hintEl);

    // --- Existing overlay elements ---
    this.loadingEl = document.getElementById('loading') ?? el('div', 'loading');
    this.loadingDetailEl = document.getElementById('loading-detail') ?? el('div');
    this.orientationEl = document.getElementById('orientation-warning') ?? el('div');
  }

  setPerfMetrics(m: PerfMetrics): void {
    const fpsClass = m.fps >= 55 ? 'fps-good' : m.fps >= 28 ? 'fps-warn' : 'fps-bad';
    const gpu = m.gpuMs == null ? 'N/A' : `${m.gpuMs.toFixed(1)} ms`;
    this.perfEl.innerHTML =
      `<div class="panel__title">Desempenho</div>` +
      row('FPS', `<span class="${fpsClass}">${m.fps.toFixed(0)}</span>`) +
      row('Frame', `${m.frameTimeMs.toFixed(1)} ms`) +
      row('p95', `${m.p95.toFixed(1)} ms`) +
      row('Draws', `${m.drawCalls}`) +
      row('Tris', formatTri(m.triangles)) +
      row('Res', `${(m.resolutionScale * 100).toFixed(0)}%`) +
      row('GPU', gpu) +
      row('Heap', m.jsHeapMB ? `${m.jsHeapMB.toFixed(0)} MB` : 'N/A');
  }

  setQuality(profile: QualityProfile, auto: boolean, tier: string): void {
    for (const [sel, btn] of this.buttons) {
      const active =
        (auto && sel === 'auto') || (!auto && sel === tier);
      btn.classList.toggle('active', active);
    }
    const autoLabel = auto ? 'auto' : 'manual';
    this.qualityStatusEl.textContent = `Tier: ${profile.tier} · alvo ${profile.targetFps}fps · ${autoLabel}`;
  }

  setDiagnostics(report: DiagnosticReport): void {
    this.diagnostics.render(report);
  }

  setLoadingVisible(visible: boolean, detail?: string): void {
    if (detail !== undefined) this.loadingDetailEl.textContent = detail;
    this.loadingEl.classList.toggle('hidden', !visible);
  }

  setLoadingDetail(detail: string): void {
    this.loadingDetailEl.textContent = detail;
  }

  setOrientation(isPortrait: boolean): void {
    this.orientationEl.toggleAttribute('hidden', !isPortrait);
  }

  showHint(text: string, autoHideMs = 6000): void {
    this.hintEl.textContent = text;
    this.hintEl.classList.remove('hidden');
    window.clearTimeout(this.hintTimer);
    if (autoHideMs > 0) {
      this.hintTimer = window.setTimeout(() => this.hintEl.classList.add('hidden'), autoHideMs);
    }
  }

  hideHint(): void {
    this.hintEl.classList.add('hidden');
  }
}

/* ---------------- helpers ---------------- */

function el(tag: string, className = ''): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function row(k: string, v: string): string {
  return `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`;
}

function formatTri(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return `${n}`;
}
