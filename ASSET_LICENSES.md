# Licenças de Assets e Dependências — Invoy

Nenhum asset externo de terceiros foi baixado ou embutido nesta etapa. Os assets
presentes no repositório são **gerados proceduralmente pelo próprio projeto** ou
**copiados de dependências npm com licença permissiva**, conforme detalhado abaixo.

## Assets próprios (gerados por `scripts/generate-assets.mjs`)

| Arquivo | Origem | Licença |
|---|---|---|
| `public/icons/icon-192.png` | Gerado proceduralmente (PNG RGBA) | MIT (projeto Invoy) |
| `public/icons/icon-512.png` | Gerado proceduralmente (PNG RGBA) | MIT (projeto Invoy) |
| `public/icons/icon.svg` | SVG autoral | MIT (projeto Invoy) |
| `public/assets/models/test_cube.glb` | glTF 2.0 binário gerado por script (cubo PBR para teste de pipeline) | MIT (projeto Invoy) |

> Nota: `test_cube.glb`, os materiais PBR e a geometria da `TechnicalTestScene`
> são **fixtures técnicos de validação**, não assets definitivos do jogo. Assets
> artísticos finais serão adicionados nas etapas seguintes com licenças compatíveis
> (preferencialmente CC0 / CC-BY), sempre listados aqui com autoria e URL.

## Decodificadores copiados de `three@0.188.0` (`postinstall`)

Copiados por `scripts/copy-decoder-assets.mjs` para `public/vendor/` a fim de
eliminar dependência de CDN em runtime e habilitar uso offline/PWA:

| Arquivo(s) | Componente | Licença upstream |
|---|---|---|
| `public/vendor/draco/**` | Google Draco decoder (WASM + wrapper JS) | Apache-2.0 (Google) |
| `public/vendor/basis/**` | Basis Universal / KTX2 transcoder (WASM + JS) | Apache-2.0 (Binomial LLC / Google) |
| `public/vendor/meshopt_decoder.module.js` | meshoptimizer decoder | MIT (Arseny Kapoulkine) |

Licenças e avisos originais acompanham os arquivos em `node_modules/three` e em
`public/vendor/*/README.md` quando fornecidos.

## Dependências npm (licenças declaradas)

| Pacote | Versão | Licença | Uso |
|---|---|---|---|
| `three` | 0.188.0 | MIT | Motor gráfico WebGL2, loaders glTF/Draco/KTX2/Meshopt, `RoomEnvironment` |
| `@types/three` | 0.188.0 | MIT | Tipos TypeScript |
| `vite` | 8.4.6 | MIT | Bundler / dev server |
| `vite-plugin-pwa` | 2.0.0 | MIT | Manifesto + Service Worker (Workbox) |
| `vitest` | 5.1.2 | MIT | Testes unitários |
| `typescript` | 7.1.2 | Apache-2.0 | Verificação de tipos |
| `workbox-build`, `workbox-window` | ^7.4.1 | Apache-2.0 / MIT | Cache offline do PWA |
| `jsdom` | ^25.0.0 | MIT | Ambiente de teste DOM |
| `@types/node` | ^22.0.0 | MIT | Tipos Node |

## Regras para adições futuras

1. Somente assets com licença compatível com distribuição comercial e modificação
   (ex.: CC0, CC-BY, MIT, Apache-2.0). **Proibido** conteúdo "all rights reserved"
   sem contrato explícito, e **proibido** usar material de inZOI ou de terceiros.
2. Todo asset novo deve registrar aqui: arquivo, autoria, licença, URL de origem
   e eventuais atribuições obrigatórias.
3. Nenhuma credencial ou chave de API de serviço externo em código ou assets.
