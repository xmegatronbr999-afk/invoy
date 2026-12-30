# Estado do Projeto — Invoy

**Data:** 2026-12-30
**Branch:** `arena/ed848afe-invoy` (base: `55d5b2ac39c7ec62aeb403b32ed9f31df9b220a7`)
**Etapa ativa:** ETAPA 01 — Fundação técnica
**Escopo:** somente ETAPA 01. Etapas posteriores **não** foram desenvolvidas.

## O que está implementado

Núcleo do motor e pipeline gráfico completo para validação técnica:

- `Engine` assíncrono, `GameLoop` com clamp de delta, `EventBus` tipado, `Logger`.
- `Renderer` WebGL2 atrás de `IRenderer`: ACES Filmic, sRGB, PCFSoft shadows,
  cap de pixelRatio por tier, resolução dinâmica, `GpuTimer` opcional via
  `EXT_disjoint_timer_query_webgl2`.
- `SceneManager` (fog, background, IBL via `EnvironmentProbe` + `RoomEnvironment`),
  `CameraController` (órbita amortecida, pitch limitado, follow, pinch/wheel),
  `LightingRig` (1 sol com sombra + hemi + ambient + ciclo diurno).
- `ResourceManager` com ref-count e deduplicação de loads concorrentes;
  `GLTFModelLoader` com Draco, KTX2/Basis, Meshopt e `SkeletonUtils.clone`;
  `TextureManager`; `MaterialFactory` (PBR Standard/Physical).
- `CapabilityDetector` (pontuação pura 0..100 + sondagem real de WebGL/WebGPU,
  `MAX_TEXTURE_SIZE`, anisotropia, `EXT_color_buffer_float`, etc.).
- `PerformanceMonitor` (FPS, p95/p99, draw calls, triângulos, geometrias,
  texturas, programas, heap JS, GPU ms) e `AdaptiveQuality` (resolução dinâmica
  + degradação/subida de tiers baixo/médio/alto/ultra).
- `InputManager` + `TouchControls` (joystick virtual, drag de câmera, pinça,
  wheel e WASD/setas para preview desktop) + `ResponsiveUI` (HUD, seletor de
  qualidade, diagnóstico, loading, aviso de orientação).
- `SelfTest` em navegador: valida WebGL2/WebGPU, textura, anisotropia, memória,
  CPU, toque e presença real dos binários de decodificação servidos localmente.
- `TechnicalTestScene`: materiais PBR (metal, plástico, clearcoat), IBL, sombras
  suaves, carregamento de `test_cube.glb`, avatar controlável, anel instanciado
  (GPU instancing), campo de `THREE.LOD` e frustum culling padrão.
- PWA instalável: manifesto horizontal/standalone, ícones, service worker
  (Workbox) e decodificadores em `public/vendor/` (sem CDN em runtime).
- Assets técnicos próprios gerados por `scripts/generate-assets.mjs` (ícones PNG/SVG
  e GLB glTF 2.0 válido) — sem placeholders externos nem serviços pagos.

## Validação executada (fatos, não estimativas)

| Verificação | Comando / método | Resultado |
|---|---|---|
| TypeScript strict | `npx tsc --noEmit` | **PASS** (0 erros) |
| Testes unitários | `npm test` (Vitest) | **PASS** — 30 testes em 6 arquivos |
| Build de produção PWA | `npm run build` | **PASS** — 48 módulos, `dist/` + `sw.js` (28 entradas, ~5,06 MB precache) |
| Integridade do GLB | `tests/assets.test.ts` | **PASS** — header glTF 2.0, chunks JSON/BIN, buffers/accessors/material/min-max |
| Presença de decodificadores e ícones | `tests/assets.test.ts` | **PASS** — Draco, Basis, Meshopt, PNG/SVG |
| SelfTest (lógica) | `tests/assets.test.ts` (fetch stub) | **PASS** — relatório sem falhas |
| Preview HTTP | `curl` em `npm run dev` | **PASS** — 200 para `/`, `/src/main.ts`, GLB, WASM/JS decodificadores, ícones; Host customizado aceito |

Durante a validação, **4 bugs reais foram encontrados e corrigidos**:
1. `CapabilityDetector`: referência morta `_maxAniso` e regex de Adreno de última geração
   (`Adreno (TM) 830`) que não pontuava o tier alta corretamente.
2. `GpuTimer`: `currentQuery` nunca atribuído em `begin()`.
3. `LightingRig.setShadowMapSize`: chamada a método inexistente ao realocar shadow map.
4. `ResourceManager.load`: loads concorrentes da mesma chave duplicavam o loader;
   adicionada deduplicação de promise in-flight.
5. `Renderer.setQuality`: `pixelRatioCap` era `readonly` e não era atualizado ao
   trocar manualmente de tier; corrigido.
6. `percentile`: p95/p99 usavam `floor` (subestimando a cauda); trocado para
   nearest-rank (`ceil`).

## Limitações conhecidas e honestas

- **FPS em dispositivos físicos ainda não medido:** o sandbox não tem GPU física
  nem navegador headless com WebGL. As metas de 30/60 FPS são arquitetura e
  orçamento, **não** resultados de benchmark em aparelhos. A validação em aparelho
  real é o primeiro passo de verificação da ETAPA 02.
- **Occlusion Culling:** não implementado nesta etapa; depende de geometria do
  mundo real (a cena técnica é aberta). Frustum culling está ativo (padrão three).
- **Texture Streaming:** apenas cache com ref-count + carregamento sob demanda e
  cap de anisotropia. Streaming por distância/mipmap progressivo virá com o mundo.
- **Web Workers / WASM:** os decodificadores Draco/Basis usam WASM oficial; não
  há workers próprios ainda (sem necessidade comprovada na cena técnica).
- **WebGPU:** detectado e registrado, mas o backend ativo é WebGL2. A interface
  `IRenderer` está pronta para adicionar `three/webgpu` quando a cobertura real
  justificar.
- **MSAA (antialias):** definido na criação do contexto WebGL; trocas de tier que
  cruzam o limite low↔medium+ mantêm a configuração inicial (documentado em
  `PERFORMANCE.md`). A resolução dinâmica e as sombras mudam normalmente.
- **Modelos da cena técnica:** geometria procedural e um GLB gerado por script,
  adequados para teste de pipeline; não são assets finais do jogo.

## Próximo passo

Somente após confirmação: ETAPA 02 (mundo, personagens e gameplay). Nada das
etapas seguintes foi iniciado.
