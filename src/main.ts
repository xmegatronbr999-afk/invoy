import './style.css';
import { Engine } from './core/Engine';
import { ResponsiveUI } from './ui/ResponsiveUI';
import { TechnicalTestScene } from './scenes/TechnicalTestScene';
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
      scene: new TechnicalTestScene(),
      onPerf: (m) => ui.setPerfMetrics(m),
      onQualityChanged: (profile, auto) => ui.setQuality(profile, auto, profile.tier),
      onDiagnostics: (report) => ui.setDiagnostics(report),
    });
    ui.setLoadingVisible(false);
    ui.showHint('Arraste para orbitar · Pinça para zoom · Joystick para mover', 7000);
    engine.start();
    logger.info('app', 'Invoy ETAPA 01 inicializado');
  } catch (err) {
    logger.error('app', 'Falha ao inicializar o motor', err);
    ui.setLoadingVisible(true, 'Não foi possível iniciar o motor gráfico. Verifique o suporte a WebGL2.');
  }
}

void bootstrap(canvas, uiRoot);
