import * as THREE from 'three';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { logger } from './Logger';
import type { FrameInput, InputVector } from './events';
import { detectCapabilities } from '../device/CapabilityDetector';
import { getProfile, selectAutomatic } from '../device/QualitySettings';
import type { Capabilities, QualityProfile, QualityTier } from '../device/types';
import { Renderer } from '../renderer/Renderer';
import { GpuTimer } from '../renderer/GpuTimer';
import { SceneManager } from '../scene/SceneManager';
import { CameraController } from '../scene/CameraController';
import { LightingRig } from '../scene/LightingRig';
import { ResourceManager } from '../resources/ResourceManager';
import { GLTFModelLoader } from '../resources/GLTFModelLoader';
import { TextureManager } from '../resources/TextureManager';
import { EnvironmentProbe } from '../graphics/EnvironmentProbe';
import { PerformanceMonitor, type PerfMetrics } from '../perf/PerformanceMonitor';
import { AdaptiveQuality } from '../perf/AdaptiveQuality';
import { InputManager } from '../input/InputManager';
import { TouchControls } from '../input/TouchControls';
import { runSelfTest, type DiagnosticReport } from '../diagnostics/SelfTest';
import type { EngineContext, GameScene } from '../scenes/types';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  uiRoot: HTMLElement;
  scene: GameScene;
  onPerf?: (m: PerfMetrics) => void;
  onQualityChanged?: (profile: QualityProfile, auto: boolean) => void;
  onDiagnostics?: (report: DiagnosticReport) => void;
  initialQuality?: QualityTier | 'auto';
}

/**
 * Engine orchestrator: owns the renderer, scene graph, camera, lighting,
 * resources, input, performance monitor, adaptive quality and the game loop.
 *
 * Parameterized by a `GameScene` implementation so ETAPA 01 ships the
 * TechnicalTestScene and later stages can swap in the real world without
 * touching the foundation.
 */
export class Engine {
  readonly bus = new EventBus();
  readonly capabilities: Capabilities;
  readonly renderer: Renderer;
  readonly gpuTimer: GpuTimer | null;
  readonly sceneManager: SceneManager;
  readonly camera: CameraController;
  readonly lighting: LightingRig;
  readonly resources = new ResourceManager();
  readonly gltf: GLTFModelLoader;
  readonly textures: TextureManager;
  readonly monitor = new PerformanceMonitor();
  readonly adaptive: AdaptiveQuality;
  readonly touchControls: TouchControls;
  readonly input: InputManager;

  private loop: GameLoop;
  private gameScene: GameScene;
  private profile: QualityProfile;
  private autoQuality: boolean;
  private onPerf?: (m: PerfMetrics) => void;
  private onQualityChanged?: (profile: QualityProfile, auto: boolean) => void;

  // Accumulated per-frame input
  private move: InputVector = { x: 0, y: 0, magnitude: 0 };
  private lookDx = 0;
  private lookDy = 0;
  private zoomDelta = 0;
  private lastHudUpdate = 0;
  private diagnostics?: DiagnosticReport;
  private readonly onResize = () => this.resize();
  private readonly onVisibility = () => {
    // Reset pause-safe delta when returning from background; avoids a large
    // simulated step and lets the performance window recover cleanly.
    if (!document.hidden) this.monitor.reset();
  };

  private constructor(opts: EngineOptions, caps: Capabilities, profile: QualityProfile, auto: boolean) {
    this.capabilities = caps;
    this.profile = profile;
    this.autoQuality = auto;
    this.gameScene = opts.scene;
    this.onPerf = opts.onPerf;
    this.onQualityChanged = opts.onQualityChanged;

    this.renderer = new Renderer(opts.canvas, profile);
    this.gpuTimer = this.renderer.isWebGL2
      ? new GpuTimer(this.renderer.three.getContext() as WebGL2RenderingContext)
      : null;

    this.sceneManager = new SceneManager();
    this.lighting = new LightingRig(profile);
    this.lighting.addTo(this.sceneManager.scene);

    const aspect = Math.max(1, opts.canvas.clientWidth) / Math.max(1, opts.canvas.clientHeight);
    this.camera = new CameraController(aspect);

    const env = EnvironmentProbe.create(this.renderer.three);
    this.sceneManager.setEnvironment(env, profile.environmentIntensity);

    this.gltf = new GLTFModelLoader(this.renderer.three, this.resources);
    this.textures = new TextureManager(this.resources, Math.min(profile.maxAnisotropy, this.renderer.maxAnisotropy));

    this.touchControls = new TouchControls(this.bus, opts.uiRoot);
    this.input = new InputManager(opts.canvas, this.bus, this.touchControls.getConfig());
    this.bindInput();

    this.adaptive = new AdaptiveQuality(this.renderer, this.lighting, profile, (p) => {
      this.profile = p;
      this.sceneManager.setEnvironment(this.sceneManager.scene.environment, p.environmentIntensity);
      this.monitor.setTier(p.tier);
      this.onQualityChanged?.(p, this.autoQuality);
      this.bus.emit('quality:change', { profile: p, tier: p.tier, auto: this.autoQuality });
    });

    this.resize();
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.loop = new GameLoop(this.tick);
  }

  /** Async factory — probes capabilities, builds the renderer and scene. */
  static async create(opts: EngineOptions): Promise<Engine> {
    const caps = await detectCapabilities();
    const auto = opts.initialQuality == null || opts.initialQuality === 'auto';
    const profile =
      opts.initialQuality && opts.initialQuality !== 'auto'
        ? getProfile(opts.initialQuality)
        : selectAutomatic(caps).profile;
    logger.info(
      'engine',
      `WebGL2=${caps.webgl2} WebGPU=${caps.webgpu} score=${caps.score} tier=${profile.tier} (${auto ? 'auto' : 'manual'})`,
    );

    const engine = new Engine(opts, caps, profile, auto);
    opts.onQualityChanged?.(profile, auto);
    engine.bus.emit('capabilities:ready', caps);

    // Compatibility self-test in parallel with scene construction.
    const diagPromise = runSelfTest(caps).then((report) => {
      engine.diagnostics = report;
      engine.bus.emit('diagnostics:ready', report);
      opts.onDiagnostics?.(report);
    });

    await engine.gameScene.build(engine.getContext());
    engine.camera.setFollow(() => engine.gameScene.getPlayerPosition());
    await diagPromise;
    engine.bus.emit('scene:loaded', engine.gameScene.name);
    logger.info('engine', `scene ready: ${engine.gameScene.name}`);
    return engine;
  }

  private bindInput(): void {
    this.bus.on('input:move', (v) => { this.move = v; });
    this.bus.on('input:look', (d) => { this.lookDx += d.dx; this.lookDy += d.dy; });
    this.bus.on('input:zoom', (delta) => { this.zoomDelta += delta; });
  }

  private getContext(): EngineContext {
    return {
      scene: this.sceneManager,
      camera: this.camera,
      lighting: this.lighting,
      renderer: this.renderer,
      resources: this.resources,
      gltf: this.gltf,
      textures: this.textures,
      capabilities: this.capabilities,
      quality: this.profile,
      bus: this.bus,
      maxAnisotropy: this.renderer.maxAnisotropy,
    };
  }

  private resize(): void {
    const canvas = this.renderer.domElement;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.setAspect(w / Math.max(1, h));
  }

  /** Switch quality tier manually, or return to automatic adaptation. */
  setQuality(selection: QualityTier | 'auto'): void {
    this.autoQuality = selection === 'auto';
    const profile =
      selection === 'auto' ? selectAutomatic(this.capabilities).profile : getProfile(selection);
    this.profile = profile;
    this.adaptive.setProfile(profile);
    this.renderer.setQuality(profile);
    this.lighting.setShadowsEnabled(profile.shadowsEnabled);
    this.lighting.setShadowMapSize(profile.shadowMapSize);
    this.sceneManager.setEnvironment(this.sceneManager.scene.environment, profile.environmentIntensity);
    this.monitor.setTier(profile.tier);
    this.onQualityChanged?.(profile, this.autoQuality);
    this.bus.emit('quality:change', { profile, tier: profile.tier, auto: this.autoQuality });
    logger.info('engine', `quality → ${this.autoQuality ? 'auto' : selection} (${profile.tier})`);
  }

  isAutoQuality(): boolean {
    return this.autoQuality;
  }

  getDiagnostics(): DiagnosticReport | undefined {
    return this.diagnostics;
  }

  getMetrics(): PerfMetrics {
    return this.monitor.getMetrics();
  }

  start(): void {
    this.loop.start();
  }

  stop(): void {
    this.loop.stop();
  }

  private tick = (dt: number, now: number): void => {
    const frameInput: FrameInput = {
      move: this.move,
      look: { dx: this.lookDx, dy: this.lookDy },
      zoom: this.zoomDelta,
    };
    this.lookDx = 0;
    this.lookDy = 0;
    this.zoomDelta = 0;

    const ctx = this.getContext();

    // --- simulation ---
    this.camera.rotate(frameInput.look.dx, frameInput.look.dy);
    this.camera.zoom(frameInput.zoom);
    this.gameScene.update(dt, frameInput, ctx);
    this.camera.update(dt);
    this.lighting.update(dt);
    this.sceneManager.update(dt);

    // --- render (GPU timing when the extension is available) ---
    this.gpuTimer?.begin();
    this.renderer.render(this.sceneManager.scene, this.camera.camera);
    this.gpuTimer?.end();
    this.monitor.setGpuMs(this.gpuTimer?.poll() ?? null);

    // --- performance + adaptive quality ---
    this.monitor.recordFrame(dt * 1000, this.renderer.getInfo());
    this.monitor.setResolutionScale(this.adaptive.getResolutionScale());
    if (this.autoQuality) this.adaptive.update(dt, this.monitor.getMetrics());
    if (now - this.lastHudUpdate >= 250) {
      this.lastHudUpdate = now;
      this.monitor.sampleHeap();
      const metrics = this.monitor.getMetrics();
      this.bus.emit('perf:sample', metrics);
      this.onPerf?.(metrics);
    }
  };

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.input.dispose();
    this.gameScene.dispose();
    this.resources.releaseAll();
    this.sceneManager.dispose();
    this.lighting.dispose();
    this.camera.dispose();
    this.renderer.dispose();
    this.bus.clear();
  }
}

export { THREE };
