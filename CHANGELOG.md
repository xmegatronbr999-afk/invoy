# Changelog — Invoy

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).
Versões semânticas; `Unreleased` registra trabalho em andamento.

## [0.1.0] — 2026-12-30 — ETAPA 01: Fundação técnica

### Added
- Estrutura modular TypeScript/Vite em `src/` com 12 subsistemas e `tests/`.
- Decisão arquitetural documentada: **Three.js 0.188.0 + WebGL2** atrás de
  `IRenderer`, com detecção de WebGPU e abstração pronta para backend futuro.
- `Engine`, `GameLoop` (clamp de delta), `EventBus` tipado, `Logger`.
- `Renderer` WebGL2: ACES Filmic, sRGB, PCFSoft shadows, cap de pixelRatio,
  resolução dinâmica; `GpuTimer` opcional (`EXT_disjoint_timer_query_webgl2`).
- `SceneManager` (fog/background/IBL), `CameraController` (órbita amortecida,
  follow, pinch/wheel), `LightingRig` (1 sol sombreado + ciclo diurno),
  `EnvironmentProbe` (PMREM/RoomEnvironment + `RGBELoader`).
- `ResourceManager` (ref-count + dedupe de in-flight), `GLTFModelLoader`
  (Draco/KTX2/Meshopt/SkeletonUtils), `TextureManager`, `MaterialFactory` PBR.
- `CapabilityDetector` (pontuação 0..100 + sondagem WebGL/WebGPU), `QualitySettings`
  (baixo/médio/alto/ultra + seleção automática com travas de segurança).
- `PerformanceMonitor` (FPS, p95/p99, draws, triângulos, heap, GPU) e
  `AdaptiveQuality` (resolução dinâmica + histerese de tiers).
- `InputManager` (joystick, arraste, pinça, wheel, WASD/setas), `TouchControls`,
  `ResponsiveUI` (HUD, seletor de qualidade, diagnóstico, loading, orientação),
  `DiagnosticsPanel`, `SelfTest` de compatibilidade no navegador.
- `TechnicalTestScene`: PBR/IBL/sombras, carregamento de `test_cube.glb`,
  avatar móvel, GPU instancing, `THREE.LOD`, frustum culling.
- PWA instalável: manifesto horizontal/standalone, ícones PNG/SVG, Workbox SW,
  decodificadores Draco/Basis/Meshopt copiados localmente via `postinstall`.
- `scripts/generate-assets.mjs`: ícones e GLB glTF 2.0 técnico gerados proceduralmente.
- Documentação: `README.md`, `PROJECT_STATE.md`, `ARCHITECTURE.md`, `ROADMAP.md`,
  `ASSET_LICENSES.md`, `PERFORMANCE.md`, `CHANGELOG.md`.
- 30 testes unitários Vitest em 6 arquivos.

### Fixed (durante a validação da fundação)
- `GpuTimer.begin()`: atribuição de `currentQuery` antes do `end()`.
- `LightingRig.setShadowMapSize()`: realocação correta do shadow map sem método inexistente.
- `CapabilityDetector`: remoção de referência morta `_maxAniso`, propagação de
  `maxAnisotropy`/float buffers e correção da regex para `Adreno (TM) 8xx`.
- `ResourceManager.load()`: deduplicação de carregamentos concorrentes da mesma chave.
- `Renderer.setQuality()`: atualização de `pixelRatioCap` ao trocar de tier.
- `math.percentile()`: nearest-rank para p95/p99 não subestimarem a cauda.
- `InputManager`: direção da pinça invertida para aproximar ao afastar os dedos.

### Validated
- `npx tsc --noEmit`: 0 erros.
- `npm test`: 30/30 passaram.
- `npm run build`: build PWA de produção gerado com sucesso.
- `curl` no dev server: 200 para HTML, entrada, GLB, decodificadores e ícones.
- **Não validado:** FPS/GPU/touch em dispositivo físico (sem GPU móvel no sandbox).

### Scope
- Somente ETAPA 01. Etapas seguintes não implementadas.
