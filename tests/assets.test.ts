import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { classifyDevice } from '../src/device/CapabilityDetector';
import { runSelfTest } from '../src/diagnostics/SelfTest';

const root = resolve(process.cwd());

describe('shipped binary assets', () => {
  it('ships a structurally valid glTF 2.0 binary test model', () => {
    const p = resolve(root, 'public/assets/models/test_cube.glb');
    const buf = readFileSync(p);
    expect(buf.readUInt32LE(0)).toBe(0x46546c67); // "glTF"
    expect(buf.readUInt32LE(4)).toBe(2);
    expect(buf.readUInt32LE(8)).toBe(buf.length);

    const jsonLength = buf.readUInt32LE(12);
    expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // "JSON"
    const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
    expect(json.asset.version).toBe('2.0');
    expect(json.meshes.length).toBeGreaterThan(0);
    expect(json.materials.length).toBeGreaterThan(0);
    const pos = json.accessors.find(
      (a: { type: string; min?: number[]; max?: number[] }) => a.type === 'VEC3' && a.min && a.max,
    );
    expect(pos).toBeDefined();
    expect(pos.min).toEqual([-0.5, -0.5, -0.5]);
    expect(pos.max).toEqual([0.5, 0.5, 0.5]);

    const binOffset = 20 + jsonLength;
    expect(buf.readUInt32LE(binOffset + 4)).toBe(0x004e4942); // "BIN\0"
    const binLength = buf.readUInt32LE(binOffset);
    expect(binOffset + 8 + binLength).toBe(buf.length);
    expect(json.buffers[0].byteLength).toBe(binLength);
  });

  it('ships PWA icons and the local decoder binaries (offline-capable)', () => {
    const required = [
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/icon.svg',
      'public/vendor/draco/draco_decoder.wasm',
      'public/vendor/draco/draco_wasm_wrapper.js',
      'public/vendor/basis/basis_transcoder.wasm',
      'public/vendor/basis/basis_transcoder.js',
      'public/vendor/meshopt_decoder.module.js',
    ];
    for (const rel of required) {
      const p = resolve(root, rel);
      expect(existsSync(p), `arquivo ausente: ${rel}`).toBe(true);
      expect(readFileSync(p).length, `arquivo vazio: ${rel}`).toBeGreaterThan(0);
    }
  });
});

describe('runSelfTest', () => {
  it('builds a diagnostic report reflecting device facts and decoder fetches', async () => {
    const caps = classifyDevice({
      hardwareConcurrency: 8,
      deviceMemory: 4,
      gpuRenderer: 'Adreno (TM) 640',
      maxTextureSize: 8192,
      isMobile: true,
      webgl2: true,
      pixelRatio: 2,
      touch: true,
    });
    caps.maxAnisotropy = 8;
    caps.colorBufferFloat = true;
    caps.renderer = 'Adreno (TM) 640';

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => ({ ok: true })) as unknown as typeof fetch;
    try {
      const report = await runSelfTest(caps);
      expect(report.failed).toBe(0);
      expect(report.checks.find((c) => c.id === 'webgl2')?.status).toBe('ok');
      expect(report.checks.find((c) => c.id === 'draco')?.status).toBe('ok');
      expect(report.checks.find((c) => c.id === 'ktx2')?.status).toBe('ok');
      expect(report.checks.find((c) => c.id === 'meshopt')?.status).toBe('ok');
      expect(report.summary).toContain('PBR/IBL');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
