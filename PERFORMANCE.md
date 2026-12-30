# Desempenho — Invoy

## Metas

- **30 FPS estáveis** em celulares intermediários compatíveis (WebGL2).
- **60 FPS** em dispositivos potentes.
- Sem sacrifício desnecessário de realismo visual: usar técnicas adaptativas.

> **Importante:** estas são metas de projeto. Não há medição em dispositivo físico
> nesta etapa (o ambiente de desenvolvimento não dispõe de GPU móvel real). Ver
> `PROJECT_STATE.md` para a lista exata do que foi validado.

## Orçamentos adotados (mobile first)

| Parâmetro | Orçamento / decisão | Justificativa |
|---|---|---|
| `devicePixelRatio` | cap 1.0 / 1.5 / 2.0 / 2.0 (low→ultra) | Em telas 3x, renderizar a 3x custa 9× o fill de 1x |
| Luzes com sombra | **1** (`DirectionalLight`) | Cada shadow pass adiciona um render da cena |
| Shadow map | 1024 / 1024 / 2048 / 4096 | Escalado por tier, realocado via `setShadowMapSize` |
| Antialias (MSAA) | off no low, on nos demais | Definido na criação do contexto (limitação WebGL) |
| Draw calls | < 50 no mundo mobile | Instanciamento + LOD + frustum culling |
| Formato de textura | KTX2/Basis + Meshopt + Draco | Reduz download e memória de GPU/VRAM |
| Anisotropia | limitada ao tier e ao máximo do GPU | Custo de bandwidth em mobile |

## Monitoramento (`PerformanceMonitor`)

A cada frame são coletados:
- Tempo de frame (ms) e FPS derivado, com janela deslizante de 180 amostras (~3 s).
- **p95 / p99** por nearest-rank — usados para detectar engasgos que a média esconde.
- `drawCalls`, `triangles`, `geometries`, `textures`, `programs` (`renderer.info`).
- `gpuMs` via `EXT_disjoint_timer_query_webgl2`, quando disponível; **N/A** quando
  a extensão não existe (comum em mobile) — nunca valor inventado.
- `jsHeapMB` via `performance.memory`, quando o navegador expõe (Chromium); N/A em iOS/Safari.

O HUD exibe FPS, frame, p95, draws, triângulos, resolução %, GPU e heap a cada
250 ms. O painel de diagnóstico mostra capacidades e presença dos decodificadores.

## Qualidade adaptativa (`AdaptiveQuality`)

Avaliação a cada 1 s, com histerese para evitar oscilação:

1. **Resolução dinâmica** (primeiro recurso, sem realocação):
   - FPS < 90% do alvo → `resolutionScale *= 0.92` (limitado a `resolutionScaleMin`).
   - FPS > 112% do alvo e escala < 1 → `+0.04` até 1.0.
2. **Tier** (fallback escalonado):
   - FPS < 55% do alvo por 3 avaliações → `stepDown(tier)` (low → medium → high → ultra).
   - FPS > 130% do alvo com resolução em 100% por 8 avaliações → `stepUp(tier)`.
3. **Travas de segurança** em `selectAutomatic`:
   - Sem WebGL2 → `low`, sombras desligadas.
   - `deviceMemory <= 2 GB` → no máximo `medium`.

### Limitação conhecida: MSAA

O parâmetro `antialias` do contexto WebGL2 é imutável após a criação. Quando uma
troca de tier cruza o limite `low` (sem MSAA) ↔ `medium+` (com MSAA), o motor mantém
a configuração do contexto inicial e registra o fato no log. Resolução dinâmica,
sombras, cap de pixelRatio e intensidade de IBL mudam normalmente. Recriar o
canvas para alternar MSAA em runtime é uma melhoria futura avaliável.

## Técnicas previstas na arquitetura e estado atual

| Técnica | Estado na ETAPA 01 |
|---|---|
| PBR / IBL / HDR (pipeline ACES + sRGB) | Implementado (`RoomEnvironment` PMREM; `RGBELoader` disponível) |
| Soft shadows | Implementado (PCFSoft, 1 luz) |
| Ambient Occlusion | Suporte a `aoMap` via glTF; SSAO/GTAO posterior |
| Skeletal animation / morph targets | Suporte preservado em `GLTFModelLoader` (`SkeletonUtils.clone`) |
| LOD | Implementado (`THREE.LOD` + `lodBias` no perfil) |
| GPU Instancing | Implementado (`InstancedMesh` na cena técnica) |
| Frustum Culling | Ativo (padrão three.js) |
| Occlusion Culling | Não implementado (depende da geometria do mundo real) |
| Dynamic Resolution | Implementado |
| Adaptive Quality | Implementado (4 tiers + auto) |
| Texture Streaming | Cache ref-counted + load sob demanda; streaming espacial futuro |
| KTX2/Basis, Meshopt, Draco | Configurados no loader, binários locais |
| Web Workers | Não usados ainda (sem carga comprovada) |
| WebAssembly | Usado via decodificadores oficiais Draco/Basis |

## Como validar em dispositivo real (ETAPA 02)

1. Abrir o preview em Android/iOS via HTTPS e instalar como PWA.
2. Registrar FPS/p95 e draws em 3 cenários: parado, girando câmera, movimentando.
3. Verificar se `AdaptiveQuality` estabiliza sem oscilar e se a temperatura não
   provoca queda sustentada abaixo de 30 FPS.
4. Ajustar `PRESETS` em `src/device/QualitySettings.ts` com base nas medições.
