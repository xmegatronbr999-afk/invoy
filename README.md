# Invoy — Simulador de Vida 3D Mobile

> ETAPA 01 — Fundação técnica (concluída e validada funcionalmente no escopo disponível).
> Este repositório contém **somente a fundação**: motor gráfico, câmera, iluminação,
> carregamento de recursos, qualidade adaptativa, controles touch, cena técnica de
> testes e PWA. Não há gameplay, mundo aberto, personagens jogáveis finais nem IA.

Invoy é um simulador de vida 3D voltado a smartphones Android/iOS, executado
diretamente no navegador, Mobile First, compatível com toque, orientação horizontal
inicialmente e instalável como PWA — sem dependência de serviços pagos.

## Escolha tecnológica

**Three.js 0.188.0 + WebGL2** como backend ativo, atrás de uma interface
`IRenderer` que prepara o projeto para um backend WebGPU futuro.

Justificativa resumida (detalhes e fontes em [ARCHITECTURE.md](ARCHITECTURE.md)):

- Three.js tem o bundle WebGL2 mais leve (~185 KB contra ~1,8 MB do Babylon.js) e
  o melhor tempo de primeiro frame em benchmarks mobile conhecidos.
- WebGL2 é o caminho de compatibilidade real em Android/iOS hoje: WebGPU exige
  Chrome 121+/Android 12+ com chipset suportado ou Safari 26+, e o sucesso do
  `requestAdapter()` precisa ser verificado em runtime (não basta `navigator.gpu`).
- A abstração `IRenderer` + `CapabilityDetector` (que já executa `requestAdapter`)
  permite adicionar `three/webgpu` sem alterar cenas, input ou UI.

## Requisitos

- Node.js 20+ e npm.
- Navegador com WebGL2 (recomendado) ou WebGL1 (fallback limitado, sem sombras).

## Comandos

```bash
npm install        # instala dependências e copia decodificadores para public/vendor
npm run dev        # servidor de desenvolvimento (0.0.0.0:5173, pronto para preview)
npm run build      # tsc --noEmit + build de produção PWA (dist/)
npm run preview    # serve o build de produção (0.0.0.0:4173)
npm test           # testes unitários Vitest (30 testes)
npm run gen:assets # regenera ícones PWA e o GLB técnico de teste
```

## Funcionalidades entregues na ETAPA 01

| Sub-etapa | Entrega |
|---|---|
| 1–3 | Inspeção do ambiente, pesquisa comparativa e decisão arquitetural documentada |
| 4–5 | Dependências fixadas e estrutura modular em `src/` |
| 6 | `Engine`, `GameLoop`, `EventBus`, `Logger`, `Renderer`, `GpuTimer` |
| 7 | `SceneManager`, `CameraController` orbit/damped, `LightingRig` com ciclo diurno, `EnvironmentProbe` (IBL/PMREM) |
| 8 | `GLTFModelLoader` (GLB/glTF + Draco + KTX2/Basis + Meshopt + SkeletonUtils), `ResourceManager`, `TextureManager`, `MaterialFactory` |
| 9 | `CapabilityDetector` (pontuação 0..100 + sondagem WebGL/WebGPU) |
| 10 | `PerformanceMonitor` (FPS, p95/p99, draws, triângulos, heap, GPU) + `AdaptiveQuality` (resolução dinâmica + tiers) |
| 11 | `InputManager` (joystick, arraste, pinça, wheel, WASD) + `TouchControls` + `ResponsiveUI` + `DiagnosticsPanel` |
| 12 | `TechnicalTestScene` (PBR, IBL, sombras suaves, GLB, instanciamento GPU, LOD, avatar controlável) |
| 13 | 30 testes Vitest + `tsc --noEmit` + build de produção PWA |
| 14 | Preview executável via `npm run dev` |
| 15 | Documentação, limitações e histórico registrados neste repositório |

## Estrutura

```
src/
  core/        Engine, GameLoop, EventBus, events, Logger
  device/      CapabilityDetector, QualitySettings, types
  diagnostics/ SelfTest (checagem de compatibilidade no navegador)
  graphics/    EnvironmentProbe (IBL), MaterialFactory (PBR)
  input/       InputManager, TouchControls
  perf/        PerformanceMonitor, AdaptiveQuality
  renderer/    IRenderer, Renderer (WebGL2), GpuTimer
  resources/   ResourceManager, GLTFModelLoader, TextureManager
  scene/       SceneManager, CameraController, LightingRig
  scenes/      TechnicalTestScene, types
  ui/          ResponsiveUI, DiagnosticsPanel
  utils/       math
  main.ts      bootstrap + PWA service worker
tests/        30 testes unitários (Vitest)
scripts/      cópia de decodificadores e geração de assets técnicos
public/       ícones PWA, modelo técnico GLB, decodificadores locais
```

## Estado e documentos

- [PROJECT_STATE.md](PROJECT_STATE.md) — estado atual, validações e limitações
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e justificativas técnicas
- [ROADMAP.md](ROADMAP.md) — etapas futuras (não implementadas)
- [ASSET_LICENSES.md](ASSET_LICENSES.md) — licenças de dependências e assets
- [PERFORMANCE.md](PERFORMANCE.md) — metas, orçamentos e monitoramento
- [CHANGELOG.md](CHANGELOG.md) — histórico de alterações

## Licença

Código MIT. Third-party: consulte [ASSET_LICENSES.md](ASSET_LICENSES.md).
