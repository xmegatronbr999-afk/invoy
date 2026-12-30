import type {
  HumanManifest,
  HumanVariant,
  InspectionLod,
  InspectionSceneState,
  InspectionView,
} from '../scenes/CharacterInspectionScene';
import { formatBytes } from '../utils/math';

export interface InspectionPanelCallbacks {
  onVariantSelect: (variant: HumanVariant) => void;
  onLodSelect: (lod: InspectionLod) => void;
  onWireframeToggle: (enabled: boolean) => void;
  onEyesToggle: (enabled: boolean) => void;
  onAutoRotateToggle: (enabled: boolean) => void;
  onViewPreset: (view: InspectionView) => void;
}

/** DOM controls and technical audit readout for CharacterInspectionScene. */
export class InspectionPanel {
  private root: HTMLElement;
  private callbacks: InspectionPanelCallbacks;
  private manifest: HumanManifest | null = null;
  private state: InspectionSceneState = {
    status: 'loading', message: 'Preparando inspeção…', variant: 'male', lod: 0,
    resolvedLod: 0, wireframe: false, showEyes: true, autoRotate: false,
  };
  private variantRow: HTMLElement;
  private lodRow: HTMLElement;
  private statusEl: HTMLElement;
  private auditEl: HTMLElement;
  private wireButton: HTMLButtonElement;
  private eyesButton: HTMLButtonElement;
  private rotateButton: HTMLButtonElement;
  private variantButtons = new Map<HumanVariant, HTMLButtonElement>();
  private lodButtons = new Map<string, HTMLButtonElement>();
  private renderedVariant: HumanVariant | null = null;

  constructor(root: HTMLElement, callbacks: InspectionPanelCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    const panel = element('section', 'panel inspection-panel');
    panel.id = 'inspection-panel';
    panel.setAttribute('aria-label', 'Inspeção de personagens MakeHuman');

    const title = element('div', 'panel__title inspection-title');
    title.textContent = 'Inspeção · ETAPA 02';
    panel.appendChild(title);
    this.statusEl = element('div', 'inspection-status');
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.setAttribute('aria-live', 'polite');
    panel.appendChild(this.statusEl);

    this.variantRow = element('div', 'inspection-row');
    panel.appendChild(this.variantRow);
    this.lodRow = element('div', 'inspection-row inspection-lods');
    panel.appendChild(this.lodRow);

    const views = element('div', 'inspection-row inspection-views');
    for (const [view, label] of [['body', 'Corpo'], ['face', 'Rosto'], ['eyes', 'Olhos']] as const) {
      const button = makeButton(label, () => this.callbacks.onViewPreset(view));
      button.dataset.view = view;
      views.appendChild(button);
    }
    panel.appendChild(views);

    const toggles = element('div', 'inspection-row inspection-toggles');
    this.wireButton = makeButton('Aramado', () => this.callbacks.onWireframeToggle(!this.state.wireframe));
    this.eyesButton = makeButton('Olhos', () => this.callbacks.onEyesToggle(!this.state.showEyes));
    this.rotateButton = makeButton('Girar', () => this.callbacks.onAutoRotateToggle(!this.state.autoRotate));
    toggles.append(this.wireButton, this.eyesButton, this.rotateButton);
    panel.appendChild(toggles);

    this.auditEl = element('div', 'inspection-audit');
    panel.appendChild(this.auditEl);
    const note = element('div', 'inspection-note');
    note.textContent = 'Validação técnica não substitui a aprovação visual.';
    panel.appendChild(note);
    this.root.appendChild(panel);
    this.render();
  }

  setManifest(manifest: HumanManifest): void {
    this.manifest = manifest;
    this.variantButtons.clear();
    this.variantRow.replaceChildren();
    for (const report of manifest.variants) {
      const button = makeButton(report.label, () => this.callbacks.onVariantSelect(report.variant));
      button.dataset.variant = report.variant;
      this.variantButtons.set(report.variant, button);
      this.variantRow.appendChild(button);
    }
    this.renderedVariant = null;
    this.render();
  }

  setState(state: InspectionSceneState): void {
    this.state = state;
    this.render();
  }

  private render(): void {
    this.statusEl.textContent = this.state.message;
    this.statusEl.classList.toggle('inspection-status--error', this.state.status === 'error');
    for (const [variant, button] of this.variantButtons) {
      setPressed(button, variant === this.state.variant, this.state.status === 'ready');
    }
    if (this.renderedVariant !== this.state.variant) {
      this.renderedVariant = this.state.variant;
      this.renderLodButtons();
    }
    for (const [key, button] of this.lodButtons) {
      const selected = key === 'auto' ? this.state.lod === 'auto' : this.state.lod === Number(key);
      setPressed(button, selected, this.state.status === 'ready');
    }
    setPressed(this.wireButton, this.state.wireframe, this.state.status === 'ready');
    setPressed(this.eyesButton, this.state.showEyes, this.state.status === 'ready');
    setPressed(this.rotateButton, this.state.autoRotate, this.state.status === 'ready');
    this.wireButton.textContent = `Aramado ${this.state.wireframe ? 'on' : 'off'}`;
    this.eyesButton.textContent = `Olhos ${this.state.showEyes ? 'on' : 'off'}`;
    this.rotateButton.textContent = `Girar ${this.state.autoRotate ? 'on' : 'off'}`;
    this.renderAudit();
  }

  private renderLodButtons(): void {
    this.lodButtons.clear();
    this.lodRow.replaceChildren();
    const report = this.manifest?.variants.find((item) => item.variant === this.state.variant);
    const entries: [string, InspectionLod, string][] = [['auto', 'auto', 'Auto']];
    for (let lod = 0; lod < 4; lod++) {
      const triangles = report?.lods[lod]?.totalTriangles;
      entries.push([String(lod), lod, triangles == null ? `LOD${lod}` : `LOD${lod} · ${triangles}`]);
    }
    for (const [key, lod, label] of entries) {
      const button = makeButton(label, () => this.callbacks.onLodSelect(lod));
      button.dataset.lod = key;
      this.lodButtons.set(key, button);
      this.lodRow.appendChild(button);
    }
  }

  private renderAudit(): void {
    const report = this.manifest?.variants.find((item) => item.variant === this.state.variant);
    if (!report) {
      this.auditEl.textContent = 'Aguardando assets…';
      return;
    }
    const lod = report.lods[this.state.resolvedLod] ?? report.lods[0];
    const source = lod.sourceAudit;
    const topology = source?.topology;
    const topologyText = topology
      ? `topologia ${topology.boundaryEdges === 0 && topology.nonManifoldEdges === 0 ? 'fechada' : 'com bordas nativas'}`
      : 'topologia não auditada';
    this.auditEl.textContent =
      `${report.label} · ${formatBytes(report.bytes)}\n` +
      `Validador: ${report.validation.errors} erros / ${report.validation.warnings} avisos KTX2\n` +
      `LOD${this.state.resolvedLod}: ${lod.totalTriangles} tris · ${source?.sourceVertices ?? lod.sourceVertices} vértices de origem\n` +
      `${topologyText} · mapa hm08 preservado`;
  }
}

function element(tag: string, className = ''): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function makeButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function setPressed(button: HTMLButtonElement, pressed: boolean, enabled: boolean): void {
  button.classList.toggle('active', pressed);
  button.setAttribute('aria-pressed', String(pressed));
  button.disabled = !enabled;
}
