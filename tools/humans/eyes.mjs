import { readFileSync } from 'node:fs';

/** Parse the small Wavefront subset used by MakeHuman eye proxies. */
export function parseEyeObj(filePath) {
  const positions = [];
  const uvs = [];
  const faces = [];
  for (const raw of readFileSync(filePath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = line.split(/\s+/);
    if (p[0] === 'v') positions.push([+p[1], +p[2], +p[3]]);
    else if (p[0] === 'vt') uvs.push([+p[1], +p[2]]);
    else if (p[0] === 'f') {
      const face = p.slice(1).map((corner) => {
        const [v, vt] = corner.split('/');
        const vi = +v < 0 ? positions.length + +v : +v - 1;
        const ti = vt === undefined ? -1 : (+vt < 0 ? uvs.length + +vt : +vt - 1);
        return { v: vi, vt: ti };
      });
      if (face.length !== 4) throw new Error(`eye proxy must contain quads: ${filePath}`);
      faces.push(face);
    }
  }
  if (!positions.length || !faces.length) throw new Error(`eye OBJ vazio: ${filePath}`);
  return { positions, uvs, faces };
}

function parseProxy(filePath) {
  const scales = {};
  const refs = [];
  let inVerts = false;
  for (const raw of readFileSync(filePath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = line.split(/\s+/);
    const key = p[0];
    if (key === 'verts') {
      inVerts = true;
      continue;
    }
    if (inVerts && (p.length === 1 || p.length === 9)) {
      refs.push(p);
      continue;
    }
    inVerts = false;
    if (key === 'x_scale' || key === 'y_scale' || key === 'z_scale') {
      scales[key[0]] = { a: +p[1], b: +p[2], denominator: +p[3] };
    }
  }
  if (!refs.length) throw new Error(`proxy sem vértices: ${filePath}`);
  return { scales, refs };
}

/**
 * Fit a native MakeHuman eye OBJ to a parametric hm08 body.
 *
 * MakeHuman proxy coordinates are calculated in the source mesh's units. The
 * body recipe is exported in meters, so the calculation is deliberately done
 * in source units and converted back once. This preserves the native proxy's
 * barycentric bindings, offsets, and axis scales instead of approximating an
 * eyeball with a sphere.
 *
 * The returned `sourceVertexIds` are indices into the native eye OBJ, not
 * hm08 body indices. `bindings` retains the original hm08 references for audit
 * and future rigging.
 */
export function fitNativeEyes({ objPath, proxyPath, bodyPositions, sourceScale = 0.1 }) {
  const obj = parseEyeObj(objPath);
  const proxy = parseProxy(proxyPath);
  if (proxy.refs.length !== obj.positions.length) {
    throw new Error(`proxy/OBJ com contagens diferentes: ${proxy.refs.length} vs ${obj.positions.length}`);
  }
  const vertexCount = bodyPositions.length / 3;
  const positions = new Float64Array(obj.positions.length * 3);
  const bindings = [];
  const scales = [1, 1, 1];

  for (let axis = 0; axis < 3; axis++) {
    const s = proxy.scales[['x', 'y', 'z'][axis]];
    if (!s) continue;
    if (s.a < 0 || s.b < 0 || s.a >= vertexCount || s.b >= vertexCount || !s.denominator) {
      throw new Error(`escala de proxy inválida no eixo ${axis}`);
    }
    const a = bodyPositions[s.a * 3 + axis] / sourceScale;
    const b = bodyPositions[s.b * 3 + axis] / sourceScale;
    scales[axis] = Math.abs(a - b) / s.denominator;
  }

  for (let i = 0; i < proxy.refs.length; i++) {
    const p = proxy.refs[i];
    const single = p.length === 1;
    const ids = single ? [+p[0], 0, 1] : p.slice(0, 3).map(Number);
    const weights = single ? [1, 0, 0] : p.slice(3, 6).map(Number);
    const offset = single ? [0, 0, 0] : p.slice(6, 9).map(Number);
    if (ids.some((id) => !Number.isInteger(id) || id < 0 || id >= vertexCount)) {
      throw new Error(`referência hm08 inválida no proxy ${proxyPath}, vértice ${i}`);
    }
    if (weights.some((w) => !Number.isFinite(w)) || offset.some((v) => !Number.isFinite(v))) {
      throw new Error(`peso/offset inválido no proxy ${proxyPath}, vértice ${i}`);
    }
    bindings.push({ ids, weights, offset });
    for (let axis = 0; axis < 3; axis++) {
      let value = 0;
      for (let j = 0; j < 3; j++) value += (bodyPositions[ids[j] * 3 + axis] / sourceScale) * weights[j];
      value += scales[axis] * offset[axis];
      positions[i * 3 + axis] = value * sourceScale;
    }
  }

  const sides = Array.from({ length: obj.positions.length }, (_, i) => positions[i * 3] < 0 ? 'R' : 'L');
  return {
    positions,
    uvs: obj.uvs,
    quads: obj.faces.map((face) => ({ v: face.map((c) => c.v), vt: face.map((c) => c.vt) })),
    sourceVertexIds: Uint32Array.from({ length: obj.positions.length }, (_, i) => i),
    bindings,
    sides,
    scales,
    source: { objPath, proxyPath },
  };
}

/** Audit native eye UV islands, placement and source-topology preservation. */
export function auditNativeEyes(eye) {
  const result = {
    vertices: eye.positions.length / 3,
    quads: eye.quads.length,
    sides: { L: 0, R: 0 },
    uv: {},
    positionsFinite: true,
    invalidUvIndices: 0,
    invalidSourceVertexIds: 0,
    sourceTopologyPreserved: true,
    topology: { boundaryEdges: 0, nonManifoldEdges: 0, duplicateFaces: 0, degenerateFaces: 0 },
  };
  for (let i = 0; i < eye.positions.length; i++) if (!Number.isFinite(eye.positions[i])) result.positionsFinite = false;
  for (const side of eye.sides) result.sides[side]++;
  const edges = new Map();
  const faceKeys = new Set();
  const source = parseEyeObj(eye.source.objPath);
  if (source.faces.length !== eye.quads.length) result.sourceTopologyPreserved = false;
  for (let qi = 0; qi < eye.quads.length; qi++) {
    const q = eye.quads[qi];
    const sourceFace = source.faces[qi];
    if (!sourceFace || q.v.some((v, k) => v !== sourceFace[k].v) || q.vt.some((v, k) => v !== sourceFace[k].vt)) {
      result.sourceTopologyPreserved = false;
    }
    if (new Set(q.v).size !== q.v.length) result.topology.degenerateFaces++;
    const faceKey = [...q.v].sort((a, b) => a - b).join('_');
    if (faceKeys.has(faceKey)) result.topology.duplicateFaces++;
    faceKeys.add(faceKey);
    for (let k = 0; k < q.v.length; k++) {
      const a = q.v[k], b = q.v[(k + 1) % q.v.length];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
      if (!Number.isInteger(q.vt[k]) || q.vt[k] < 0 || q.vt[k] >= eye.uvs.length) result.invalidUvIndices++;
    }
  }
  for (const count of edges.values()) {
    if (count === 1) result.topology.boundaryEdges++;
    if (count > 2) result.topology.nonManifoldEdges++;
  }
  for (let i = 0; i < eye.sourceVertexIds.length; i++) {
    const id = eye.sourceVertexIds[i];
    if (!Number.isInteger(id) || id < 0 || id >= source.positions.length) result.invalidSourceVertexIds++;
  }
  for (const side of ['L', 'R']) {
    const ids = new Set(eye.sides.map((s, i) => s === side ? i : -1).filter((i) => i >= 0));
    const usedUv = new Set();
    for (const q of eye.quads) for (let k = 0; k < 4; k++) if (ids.has(q.v[k])) usedUv.add(q.vt[k]);
    const coords = [...usedUv].map((i) => eye.uvs[i]).filter(Boolean);
    result.uv[side] = coords.length ? {
      u: [Math.min(...coords.map((p) => p[0])), Math.max(...coords.map((p) => p[0]))],
      v: [Math.min(...coords.map((p) => p[1])), Math.max(...coords.map((p) => p[1]))],
    } : null;
  }
  return result;
}
