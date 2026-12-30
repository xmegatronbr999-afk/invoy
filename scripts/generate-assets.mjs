// scripts/generate-assets.mjs
//
// Generates real, license-clean project assets with zero external downloads:
//   1. PWA icons (192px + 512px PNG) and a vector SVG icon.
//   2. public/assets/models/test_cube.glb — a genuine glTF 2.0 binary model
//      (PBR material) used to validate the GLB/glTF loader pipeline end-to-end.
//
// Everything here is produced procedurally so the repo never depends on a
// placeholder or an externally-hosted binary.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outIcons = join(root, 'public', 'icons');
const outModels = join(root, 'public', 'assets', 'models');

mkdirSync(outIcons, { recursive: true });
mkdirSync(outModels, { recursive: true });

/* ------------------------------------------------------------------ */
/* Minimal, correct PNG encoder (no native deps)                        */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  const src = Buffer.from(rgba);
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter: none
    src.copy(raw, dst + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ */
/* Icon drawing                                                         */
/* ------------------------------------------------------------------ */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function makeIcon(size) {
  const px = new Uint8Array(size * size * 4);
  const bg = [11, 16, 32];
  const teal = [90, 209, 196];
  const dark = [8, 12, 24];

  const set = (x, y, c) => {
    const i = (y * size + x) * 4;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // subtle vertical gradient background
      const t = y / size;
      set(x, y, [lerp(bg[0], bg[0] + 6, t), lerp(bg[1], bg[1] + 8, t), lerp(bg[2], bg[2] + 18, t)]);
    }
  }

  // rounded-square ring mark
  const r = Math.floor(size * 0.16);
  const m0 = Math.floor(size * 0.18);
  const m1 = Math.floor(size * 0.82);
  const inRoundRect = (x, y, min, max, rad) => {
    if (x < min || x > max || y < min || y > max) return false;
    const cx = x < min + rad ? min + rad : x > max - rad ? max - rad : x;
    const cy = y < min + rad ? min + rad : y > max - rad ? max - rad : y;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= rad * rad;
  };

  const outer = (x, y) => inRoundRect(x, y, m0, m1, r);
  const inner = (x, y) => inRoundRect(x, y, Math.floor(m0 + size * 0.12), Math.floor(m1 - size * 0.12), Math.floor(r * 0.7));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (outer(x, y) && !inner(x, y)) set(x, y, teal);
    }
  }
  // center dot
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - c;
      const dy = y - c;
      if (dx * dx + dy * dy <= (size * 0.06) ** 2) set(x, y, dark);
    }
  }
  return encodePNG(size, size, px);
}

writeFileSync(join(outIcons, 'icon-192.png'), makeIcon(192));
writeFileSync(join(outIcons, 'icon-512.png'), makeIcon(512));
console.log('[generate-assets] Wrote icons/icon-192.png and icon-512.png');

/* SVG icon (resolution independent, used for maskable PWA icon) */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="96" fill="#0b1020"/>
  <rect x="110" y="110" width="292" height="292" rx="48" fill="none" stroke="#5ad1c4" stroke-width="34"/>
  <circle cx="256" cy="256" r="30" fill="#0b1020"/>
</svg>
`;
writeFileSync(join(outIcons, 'icon.svg'), svg);
console.log('[generate-assets] Wrote icons/icon.svg');

/* ------------------------------------------------------------------ */
/* Procedural GLB (glTF 2.0 binary) — a PBR cube "specimen"             */
/* ------------------------------------------------------------------ */

function buildCubeGeometry() {
  const s = 0.5;
  const faces = [
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  ];
  const pos = [];
  const nor = [];
  const idx = [];
  for (const f of faces) {
    const base = pos.length / 3;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [a, b] of corners) {
      pos.push(f.n[0] * s + f.u[0] * a * s + f.v[0] * b * s);
      pos.push(f.n[1] * s + f.u[1] * a * s + f.v[1] * b * s);
      pos.push(f.n[2] * s + f.u[2] * a * s + f.v[2] * b * s);
      nor.push(f.n[0], f.n[1], f.n[2]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const positions = new Float32Array(pos);
  const normals = new Float32Array(nor);
  const indices = new Uint16Array(idx);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const val = positions[i + k];
      if (val < min[k]) min[k] = val;
      if (val > max[k]) max[k] = val;
    }
  }
  return { positions, normals, indices, min, max };
}

function buildGLB() {
  const { positions, normals, indices, min, max } = buildCubeGeometry();

  const posBytes = positions.byteLength; // 288
  const norBytes = normals.byteLength; // 288
  const idxBytes = indices.byteLength; // 72
  const binLength = posBytes + norBytes + idxBytes;

  const bin = new Uint8Array(binLength);
  bin.set(new Uint8Array(positions.buffer), 0);
  bin.set(new Uint8Array(normals.buffer), posBytes);
  bin.set(new Uint8Array(indices.buffer), posBytes + norBytes);

  const gltf = {
    asset: { version: '2.0', generator: 'invoy-asset-gen/1.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'SpecimenCube' }],
    meshes: [
      {
        name: 'SpecimenCube',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            indices: 2,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        name: 'SpecimenPBR',
        pbrMetallicRoughness: {
          baseColorFactor: [0.18, 0.74, 0.68, 1.0],
          metallicFactor: 0.15,
          roughnessFactor: 0.45,
        },
      },
    ],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes, byteLength: norBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes + norBytes, byteLength: idxBytes, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
  };

  const enc = new TextEncoder();
  let json = enc.encode(JSON.stringify(gltf));
  // pad JSON chunk to 4-byte boundary with spaces (0x20)
  const jsonPad = (4 - (json.length % 4)) % 4;
  if (jsonPad) {
    const padded = new Uint8Array(json.length + jsonPad);
    padded.set(json);
    padded.fill(0x20, json.length);
    json = padded;
  }
  const binPad = (4 - (bin.length % 4)) % 4;
  const binPadded = binPad ? (() => {
    const b = new Uint8Array(bin.length + binPad);
    b.set(bin);
    return b;
  })() : bin;

  const total = 12 + 8 + json.length + 8 + binPadded.length;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  let o = 0;
  dv.setUint32(o, 0x46546c67, true); o += 4; // 'glTF'
  dv.setUint32(o, 2, true); o += 4; // version
  dv.setUint32(o, total, true); o += 4; // total length

  dv.setUint32(o, json.length, true); o += 4;
  dv.setUint32(o, 0x4e4f534a, true); o += 4; // 'JSON'
  new Uint8Array(out).set(json, o); o += json.length;

  dv.setUint32(o, binPadded.length, true); o += 4;
  dv.setUint32(o, 0x004e4942, true); o += 4; // 'BIN\0'
  new Uint8Array(out).set(binPadded, o); o += binPadded.length;

  return Buffer.from(out);
}

const glb = buildGLB();
writeFileSync(join(outModels, 'test_cube.glb'), glb);
console.log(`[generate-assets] Wrote assets/models/test_cube.glb (${glb.length} bytes)`);
