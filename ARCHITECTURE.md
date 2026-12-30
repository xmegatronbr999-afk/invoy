# Arquitetura — Invoy

## 1. Decisão gráfica e justificativa

### Comparativo pesquisado (fontes consultadas em 2026-12)

| Critério | Three.js | Babylon.js | WebGPU (direto) |
|---|---|---|---|
| Bundle base | ~185 KB WebGL2 / ~300 KB WebGPU | ~1,8 MB | depende do engine |
| Primeiro frame em mobile | melhor tempo medido em benchmark de Sponza | mais pesado | depende do driver |
| Ecossistema glTF/Draco/KTX2/Meshopt | maduro, oficial | maduro | incipiente |
| Cobertura real Android/iOS | WebGL2 praticamente universal | WebGL2 universal | Chrome 121+/Android 12+ com chipset suportado; Safari 26+; Firefox Android ausente |

Fontes: caniuse.com/webgpu; web.dev/blog/webgpu-supported-major-browsers (2025-11);
gpuweb/wiki/Implementation-Status (2026-10); enterno.io (2026-09, adoção real de
WebGPU ~0,004% dos carregamentos); utsubo.com three vs babylon vs playcanvas
(2026-09); driftengine.dev benchmark (2026-12); simplified.media (2026-03,
orçamentos mobile: pixelRatio ≤ 2x, uma luz com sombra, KTX2, < 50 draw calls).

**Decisão:** Three.js 0.188.0 com **WebGL2 como backend ativo**, encapsulado em
`IRenderer`. `CapabilityDetector` já executa `navigator.gpu.requestAdapter()` e
registra o resultado; um backend `three/webgpu` pode ser injetado sem alterar
`Engine`, cenas, input ou UI. Esta é uma decisão pragmática de compatibilidade,
não uma rejeição definitiva a WebGPU.

### Pipeline gráfico habilitado

- **PBR:** `MeshStandardMaterial` / `MeshPhysicalMaterial` via `MaterialFactory`.
- **IBL + HDR:** `PMREMGenerator` + `RoomEnvironment` (sem arquivo externo), com
  `ACESFilmicToneMapping` + `SRGBColorSpace` e `RGBELoader` disponível para HDRs
  licenciados no futuro (`EnvironmentProbe.fromHDR`).
- **AO:** suporte nativo do PBR (`aoMap` em glTF); mapas dedicados (SSAO/GTAO)
  ficam para quando o mundo exigir e o orçamento mobile permitir.
- **Soft Shadows:** `PCFSoftShadowMap`, uma única `DirectionalLight` com sombra,
  mapa 1024–4096 conforme o tier, `bias`/`normalBias`/`radius` calibrados.
- **Skeletal Animation / Morph Targets:** suporte nativo do three.js; preservado
  ao instanciar modelos com `SkeletonUtils.clone` em `GLTFModelLoader`.
- **LOD:** `THREE.LOD` usado na cena técnica e integrado ao `lodBias` do perfil.
- **GPU Instancing:** `THREE.InstancedMesh` usado na cena técnica (1 draw call).
- **Frustum Culling:** ativo por padrão em todo objeto three.js.
- **Dynamic Resolution Scaling:** `Renderer.setResolutionScale()` altera o
  `devicePixelRatio` efetivo em tempo real, sem realocar resources.
- **Adaptive Quality:** `AdaptiveQuality` combina resolução dinâmica e troca de
  tiers com histerese temporal.
- **Compressão / decode:** Draco, KTX2/Basis e Meshopt configurados no
  `GLTFModelLoader`, com binários servidos localmente (`public/vendor/`).
- **Web Workers / WASM:** WASM usado pelos decodificadores oficiais; Workers
  próprios ficam para tarefas comprovadamente custosas (ex.: geração de mundo).

## 2. Camadas e responsabilidades

```
main.ts ──► Engine (orquestração, ciclo de vida, input, Quality)
               ├── EventBus / Logger / GameLoop            [core]
               ├── Renderer (IRenderer) / GpuTimer         [renderer]
               ├── SceneManager / CameraController / LightingRig [scene]
               ├── EnvironmentProbe / MaterialFactory      [graphics]
               ├── ResourceManager / GLTFModelLoader / TextureManager [resources]
               ├── CapabilityDetector / QualitySettings    [device]
               ├── PerformanceMonitor / AdaptiveQuality    [perf]
               ├── InputManager / TouchControls            [input]
               ├── ResponsiveUI / DiagnosticsPanel         [ui]
               ├── SelfTest                                [diagnostics]
               └── GameScene ──► TechnicalTestScene        [scenes]
```

Regras de dependência:
- `GameScene` recebe um `EngineContext` somente-leitura; nunca acessa `window`
  ou eventos DOM diretamente.
- Input bruto (DOM) é convertido em eventos semânticos no `InputManager`
  (`input:move`, `input:look`, `input:zoom`) e acumulado por frame no `Engine`
  antes de chegar à cena como `FrameInput`.
- UI é dirigida por callbacks do `Engine` (`onPerf`, `onQualityChanged`,
  `onDiagnostics`) e não conhece detalhes do three.js.
- Módulos puros (`math`, `classifyDevice`, `QualitySettings`, `EventBus`,
  `ResourceManager`, `analyzeFrameTimes`, `AdaptiveQuality`, `runSelfTest`) não
  importam WebGL e são testados em Node.

## 3. Fluxo de inicialização

1. `main.ts` registra o service worker PWA (`virtual:pwa-register`) e monta `ResponsiveUI`.
2. `Engine.create()` executa `detectCapabilities()` (sondagem WebGL2/WebGPU +
   classificação 0..100) e escolhe o perfil automático ou o tier solicitado.
3. Constrói `Renderer`, `SceneManager`, `LightingRig`, `CameraController`,
   `EnvironmentProbe` (IBL PMREM), `ResourceManager`, `GLTFModelLoader`,
   `TouchControls` e `InputManager`.
4. Executa `SelfTest` (compatibilidade + presença dos decodificadores) em paralelo
   com `GameScene.build()` (que carrega `test_cube.glb` e monta a cena técnica).
5. Configura `camera.setFollow(...)` e inicia o `GameLoop`.

## 4. Fluxo por frame

`GameLoop.tick(dt)` → snapshot de `FrameInput` (consome e zera look/zoom acumulados;
move persiste enquanto pressionado) → `camera.rotate/zoom` → `GameScene.update`
→ `camera.update` → `lighting.update` → `sceneManager.update` → `GpuTimer.begin`
→ `renderer.render` → `GpuTimer.end/poll` → `PerformanceMonitor.recordFrame`
→ `AdaptiveQuality.update` (se auto) → emissão de `perf:sample` + HUD a cada 250 ms.

## 5. Gerenciamento de qualidade

| Tier | pixelRatioCap | Sombras | Shadow map | MSAA | IBL | Anisotropia | Alvo |
|---|---|---|---|---|---|---|---|
| low | 1.0 | não | — | não | 0.7 | 1 | 30 FPS |
| medium | 1.5 | sim | 1024 | sim | 0.85 | 4 | 30 FPS |
| high | 2.0 | sim | 2048 | sim | 1.0 | 8 | 60 FPS |
| ultra | 2.0 | sim | 4096 | sim | 1.0 | 16 | 60 FPS |

`selectAutomatic()` aplica travas de segurança: ausência de WebGL2 força `low`
sem sombras; ≤ 2 GB de RAM limita a `medium`. `AdaptiveQuality` avalia a cada
1 s: abaixo de 90% do alvo reduz resolução ×0.92; acima de 112% recupera +0.04;
abaixo de 55% por 3 s consecutivos desce um tier; acima de 130% por 8 s sobe um
tier. A mudança de tier preserva os limites de resolução dinâmica da seleção ativa.

## 6. PWA e assets locais

`vite.config.ts` usa `vite-plugin-pwa` (generateSW, autoUpdate), manifesto
`display: standalone`, `orientation: landscape`, `theme_color: #0b1020`, ícones
192/512/SVG. `scripts/copy-decoder-assets.mjs` (postinstall) copia Draco/Basis/
Meshopt de `node_modules/three` para `public/vendor/`, garantindo operação
offline sem CDN. `scripts/generate-assets.mjs` gera os ícones e o GLB técnico.
