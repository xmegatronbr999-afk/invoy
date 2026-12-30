import type { Capabilities } from '../device/types';

export type CheckStatus = 'ok' | 'warn' | 'bad' | 'info';

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface DiagnosticReport {
  checks: DiagnosticCheck[];
  summary: string;
  passed: number;
  failed: number;
}

/**
 * In-browser compatibility self-test. Runs a battery of real checks against the
 * live device and the assets we shipped:
 *   - WebGL2 / WebGPU availability
 *   - Texture / float-buffer / anisotropy capabilities
 *   - Presence of the Draco / KTX2 / Meshopt decoder binaries we copied locally
 *     (fetched over the running origin — proves the offline decode path is wired)
 *
 * This is the functional + compatibility test that executes inside the user's
 * actual browser, complementing the headless unit tests (Vitest) and the build.
 */
export async function runSelfTest(caps: Capabilities): Promise<DiagnosticReport> {
  const base = import.meta.env.BASE_URL || '/';
  const checks: DiagnosticCheck[] = [];

  checks.push(
    mk(
      'webgl2',
      'WebGL2',
      caps.webgl2 ? 'ok' : 'bad',
      caps.webgl2 ? 'suportado' : 'indisponível (fallback limitado)',
    ),
  );

  checks.push(mk('webgpu', 'WebGPU', caps.webgpu ? 'ok' : 'info', caps.webgpu ? 'adaptador ok' : 'não disponível'));

  checks.push(
    mk(
      'maxtx',
      'Textura máx.',
      caps.maxTextureSize >= 8192 ? 'ok' : caps.maxTextureSize >= 4096 ? 'warn' : 'bad',
      `${caps.maxTextureSize}px`,
    ),
  );

  checks.push(
    mk('aniso', 'Anisotropia', caps.maxAnisotropy >= 4 ? 'ok' : 'warn', `x${caps.maxAnisotropy}`),
  );

  checks.push(
    mk('float', 'Float buffer', caps.colorBufferFloat ? 'ok' : 'warn', caps.colorBufferFloat ? 'sim' : 'não'),
  );

  checks.push(
    mk(
      'mem',
      'Memória',
      caps.deviceMemory == null ? 'info' : caps.deviceMemory >= 4 ? 'ok' : caps.deviceMemory <= 2 ? 'bad' : 'warn',
      caps.deviceMemory == null ? 'n/d' : `${caps.deviceMemory} GB`,
    ),
  );

  checks.push(
    mk(
      'cores',
      'Núcleos CPU',
      caps.hardwareConcurrency >= 8 ? 'ok' : caps.hardwareConcurrency >= 4 ? 'warn' : 'bad',
      `${caps.hardwareConcurrency}`,
    ),
  );

  checks.push(mk('touch', 'Toque', caps.touch ? 'ok' : 'info', caps.touch ? 'sim' : 'não'));
  checks.push(mk('gpu', 'GPU', 'info', truncate(caps.renderer, 28)));

  // Decoder asset presence (real fetch against the running origin).
  const draco = await fetchHead(`${base}vendor/draco/draco_decoder.wasm`);
  checks.push(mk('draco', 'Decoder Draco', draco ? 'ok' : 'bad', draco ? 'presente' : 'faltando'));
  const ktx2 = await fetchHead(`${base}vendor/basis/basis_transcoder.wasm`);
  checks.push(mk('ktx2', 'Decoder KTX2', ktx2 ? 'ok' : 'bad', ktx2 ? 'presente' : 'faltando'));
  const meshopt = await fetchHead(`${base}vendor/meshopt_decoder.module.js`);
  checks.push(mk('meshopt', 'Decoder Meshopt', meshopt ? 'ok' : 'bad', meshopt ? 'presente' : 'faltando'));

  const failed = checks.filter((c) => c.status === 'bad').length;
  const passed = checks.filter((c) => c.status === 'ok' || c.status === 'info').length;

  let summary: string;
  if (failed === 0) summary = caps.webgl2 ? 'Pronto para PBR/IBL' : 'WebGL2 ausente — qualidade limitada';
  else summary = `${failed} verificação(ões) crítica(s) falharam`;

  return { checks, summary, passed, failed };
}

function mk(id: string, label: string, status: CheckStatus, detail: string): DiagnosticCheck {
  return { id, label, status, detail };
}

async function fetchHead(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
