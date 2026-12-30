# Roadmap — Invoy

> Este documento registra o planejamento. **Somente a ETAPA 01 foi executada.**
> Nenhuma funcionalidade das etapas seguintes foi implementada ou prometida como
> concluída; os itens abaixo são dependentes de validação em dispositivo físico.

## ETAPA 01 — Fundação técnica ✅ (escopo atual)

1. Inspeção do ambiente e repositório ✔
2. Pesquisa e comparação de tecnologias gráficas ✔
3. Escolha e justificação da arquitetura ✔
4. Instalação de dependências ✔
5. Estrutura modular ✔
6. Núcleo do motor gráfico ✔
7. Cenas, câmera, iluminação, recursos ✔
8. Carregamento GLB/glTF (Draco/KTX2/Meshopt) ✔
9. Detecção de capacidades ✔
10. Monitoramento de desempenho ✔
11. Controles touch e UI responsiva ✔
12. Cena técnica de testes ✔
13. Testes funcionais e de compatibilidade disponíveis ✔ (30 testes + build + SelfTest)
14. Prévia executável no navegador ✔ (`npm run dev`)
15. Registro de resultados, limitações e alterações ✔

## ETAPA 02 — Validação em dispositivos reais (próxima, não iniciada)

- Medir FPS, p95/p99, draw calls, triângulos, heap e GPU em Android intermediário
  e iOS; calibrar `QualitySettings` com dados reais.
- Validar gestos touch (joystick, pinça, rotação) e orientação em aparelhos.
- Testar instalação PWA e funcionamento offline.
- Validar carregamento de modelos Draco/KTX2/Meshopt reais e esqueletos animados.
- Ajustar MSAA / resolução dinâmica conforme thermal throttling observado.

## ETAPA 03 — Mundo base e arte (não iniciada)

- Terreno, céu/iluminação temporal, água, vegetação instanciada, LODs e
  streaming por distância.
- Assets PBR licenciados (CC0/CC-BY) documentados em `ASSET_LICENSES.md`,
  compressão KTX2/Basis e Meshopt em pipeline de build.
- Occlusion Culling onde fizer sentido (portal/occluders em interiores).
- Web Workers para geração/processamento pesado, se houver ganho comprovado.

## ETAPA 04 — Personagens e animação (não iniciada)

- Avatar PBR com rig, skeletal animation, morph targets/blend shapes faciais.
- Controller de locomoção, câmera de terceira pessoa e interação com o cenário.

## ETAPA 05 — Simulação e jogabilidade (não iniciada)

- Necessidades, rotinas, IA de NPCs, economia, construção/edição, salvamento local.

## ETAPA 06 — Polimento e lançamento (não iniciada)

- Áudio espacial, acessibilidade, localização (pt-BR/en), telemetria opcional
  e revisão de privacidade, testes de regressão e publicação PWA.

## Critérios de aceitação permanentes

- 30 FPS estáveis em celulares intermediários; 60 FPS em dispositivos potentes,
  sem sacrificar desnecessariamente o realismo visual.
- Nenhuma dependência obrigatória de serviço pago.
- Nenhum placeholder como resultado definitivo; nenhum resultado de teste inventado.
- Preservar funcionalidades existentes a cada etapa e registrar alterações no GitHub.
