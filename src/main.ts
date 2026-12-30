import './style.css';
import { Engine } from './core/Engine';
import { ResponsiveUI } from './ui/ResponsiveUI';
import { InspectionPanel } from './ui/InspectionPanel';
import { CharacterInspectionScene } from './scenes/CharacterInspectionScene';
import { logger } from './core/Logger';
import { registerSW } from 'virtual:pwa-register';

const canvas = document.getElementById('engine-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root');

if (!canvas || !uiRoot) {
  throw new Error('Invoy: elementos #engine-canvas ou #ui-root ausentes no HTML.');
}

// PWA service worker (offline shell + local decoder binaries). Enabled only in
// production builds; the dev server keeps devOptions.enabled = false.
registerSW({ immediate: true });

async function bootstrap(engineCanvas: HTMLCanvasElement, root: HTMLElement): Promise<void> {
  let engine: Engine | null = null;
  root.classList.add('inspection-mode');

  let inspectionPanel: InspectionPanel | null = null;
  const inspectionScene = new CharacterInspectionScene({
    onManifest: (manifest) => inspectionPanel?.setManifest(manifest),
    onStateChange: (state) => inspectionPanel?.setState(state),
  });
  inspectionPanel = new InspectionPanel(root, {
    onVariantSelect: (variant) => inspectionScene.selectVariant(variant),
    onLodSelect: (lod) => inspectionScene.setLod(lod),
    onWireframeToggle: (enabled) => inspectionScene.setWireframe(enabled),
    onEyesToggle: (enabled) => inspectionScene.setShowEyes(enabled),
    onAutoRotateToggle: (enabled) => inspectionScene.setAutoRotate(enabled),
    onViewPreset: (view) => inspectionScene.setViewPreset(view),
  });

  const ui = new ResponsiveUI(root, {
    onQualitySelect: (selection) => engine?.setQuality(selection),
  });

  const updateOrientation = () => ui.setOrientation(window.innerHeight > window.innerWidth);
  window.addEventListener('resize', updateOrientation);
  window.addEventListener('orientationchange', updateOrientation);
  updateOrientation();
  ui.setLoadingVisible(true, 'Detectando capacidades do dispositivo…');

  try {
    engine = await Engine.create({
      canvas: engineCanvas,
      uiRoot: root,
      scene: inspectionScene,
      onPerf: (m) => ui.setPerfMetrics(m),
      onQualityChanged: (profile, auto) => ui.setQuality(profile, auto, profile.tier),
      onDiagnostics: (report) => ui.setDiagnostics(report),
    });
    ui.setLoadingVisible(false);
    ui.showHint('Arraste para orbitar · Pinça para zoom · Escolha LOD e vistas no painel', 7000);
    engine.start();
    if (import.meta.env.DEV) {
      (globalThis as Record<string, unknown>).__invoy = { engine, inspectionScene };
    }
    logger.info('app', 'Invoy ETAPA 02 inicializado · inspeção de personagens MakeHuman');
  } catch (err) {
    logger.error('app', 'Falha ao inicializar o motor gráfico', err);
    ui.setLoadingVisible(true, 'Não foi possível carregar a cena de inspeção. Verifique WebGL2 e os assets locais.');
  }
}

void bootstrap(canvas, uiRoot);
