const edgeKey = (a, b) => a < b ? `${a}_${b}` : `${b}_${a}`;
const faceKey = (v) => [...v].sort((a, b) => a - b).join('_');

function triangulate(quads) {
  const faces = [];
  for (const q of quads) {
    for (let k = 1; k < q.v.length - 1; k++) {
      faces.push({ v: [q.v[0], q.v[k], q.v[k + 1]], vt: [q.vt[0], q.vt[k], q.vt[k + 1]], active: true });
    }
  }
  return faces;
}

/**
 * Manifold edge-collapse simplification restricted to original position
 * vertices. No averaged or newly synthesized vertex is introduced.
 *
 * The link condition is checked for every interior edge before collapse. This
 * is what prevents the holes and >2-face edges produced by independent spatial
 * clustering. Protected vertices may receive an edge collapse, but can never be
 * the removed endpoint; this keeps anatomical landmarks available at every LOD.
 */
export function simplifyOriginalVertices(quads, positions, protectedSet, targetTriangles, opts = {}) {
  const faces = triangulate(quads);
  const uvCandidates = new Map();
  for (const q of quads) {
    for (let k = 0; k < q.v.length; k++) {
      if (!uvCandidates.has(q.v[k])) uvCandidates.set(q.v[k], new Set());
      uvCandidates.get(q.v[k]).add(q.vt[k]);
    }
  }
  const sourceUvs = opts.uvs ?? null;
  const bestUv = (vertex, fallback) => {
    const candidates = uvCandidates.get(vertex);
    if (!candidates?.size || !sourceUvs) return fallback;
    const f = sourceUvs[fallback];
    if (!f) return fallback;
    let best = fallback, bestDistance = Infinity;
    for (const candidate of candidates) {
      const c = sourceUvs[candidate];
      if (!c) continue;
      const distance = (c[0] - f[0]) ** 2 + (c[1] - f[1]) ** 2;
      if (distance < bestDistance || (distance === bestDistance && candidate < best)) {
        best = candidate;
        bestDistance = distance;
      }
    }
    return best;
  };
  const vertexCount = positions.length / 3;
  const vertexFaces = Array.from({ length: vertexCount }, () => new Set());
  const neighbors = Array.from({ length: vertexCount }, () => new Set());
  const edgeFaces = new Map();
  const faceKeys = new Map();
  let triangleCount = faces.length;
  let collapses = 0;
  let passes = 0;

  const addFace = (index) => {
    const f = faces[index];
    f.active = true;
    for (const v of f.v) vertexFaces[v].add(index);
    for (let k = 0; k < 3; k++) {
      const a = f.v[k], b = f.v[(k + 1) % 3], key = edgeKey(a, b);
      let set = edgeFaces.get(key);
      if (!set) {
        set = new Set();
        edgeFaces.set(key, set);
        neighbors[a].add(b);
        neighbors[b].add(a);
      }
      set.add(index);
    }
    faceKeys.set(faceKey(f.v), index);
  };

  const removeFace = (index) => {
    const f = faces[index];
    if (!f.active) return;
    for (const v of f.v) vertexFaces[v].delete(index);
    for (let k = 0; k < 3; k++) {
      const a = f.v[k], b = f.v[(k + 1) % 3], key = edgeKey(a, b);
      const set = edgeFaces.get(key);
      if (!set) continue;
      set.delete(index);
      if (set.size === 0) {
        edgeFaces.delete(key);
        neighbors[a].delete(b);
        neighbors[b].delete(a);
      }
    }
    faceKeys.delete(faceKey(f.v));
    f.active = false;
  };

  for (let i = 0; i < faces.length; i++) addFace(i);

  const oppositeVertices = (edge) => {
    const set = edgeFaces.get(edge);
    if (!set || set.size !== 2) return null;
    const [a, b] = edge.split('_').map(Number);
    const result = [];
    for (const index of set) {
      const f = faces[index];
      const opposite = f.v.find((v) => v !== a && v !== b);
      if (opposite === undefined) return null;
      result.push(opposite);
    }
    return result.length === 2 && result[0] !== result[1] ? result : null;
  };

  const canCollapse = (a, b) => {
    if (a === b || protectedSet.has(a) && protectedSet.has(b)) return false;
    const edge = edgeKey(a, b);
    const opposite = oppositeVertices(edge);
    if (!opposite) return false; // keep the surface closed
    const common = [];
    for (const n of neighbors[a]) if (neighbors[b].has(n)) common.push(n);
    if (common.length !== 2) return false;
    if (!opposite.every((v) => common.includes(v))) return false;

    // Simulate the affected faces before mutating the mesh. This catches
    // duplicate faces and accidental non-manifold replacements at UV seams.
    const affected = new Set([...vertexFaces[a], ...vertexFaces[b]]);
    const removed = new Set();
    const replacements = [];
    for (const index of affected) {
      const f = faces[index];
      if (f.v.includes(a) && f.v.includes(b)) {
        removed.add(index);
        continue;
      }
      if (!f.v.includes(b)) continue;
      const v = f.v.map((x) => x === b ? a : x);
      if (new Set(v).size !== 3) return false;
      replacements.push({ index, v });
    }
    const nextKeys = new Set();
    for (const { v } of replacements) {
      const key = faceKey(v);
      if (nextKeys.has(key)) return false;
      nextKeys.add(key);
    }
    for (const [key, index] of faceKeys) {
      if (affected.has(index) || removed.has(index)) continue;
      if (nextKeys.has(key)) return false;
    }
    return { edge, opposite, affected, removed, replacements };
  };

  // Apply a plan with explicit UV preservation. Keeping this separate from
  // `canCollapse` makes the topology checks auditable and avoids hidden
  // changes to the source UV corner indices.
  const applyPlan = (a, b, plan) => {
    let keep = a, remove = b;
    if (protectedSet.has(b) && !protectedSet.has(a)) [keep, remove] = [b, a];
    else if (!protectedSet.has(a) && !protectedSet.has(b) && keep > remove) [keep, remove] = [remove, keep];
    if (protectedSet.has(remove)) return false;
    const actual = canCollapse(keep, remove);
    if (!actual) return false;

    const affectedFaces = new Map();
    for (const index of actual.affected) affectedFaces.set(index, {
      v: [...faces[index].v], vt: [...faces[index].vt],
    });
    for (const index of actual.removed) removeFace(index);
    for (const { index } of actual.replacements) {
      const old = affectedFaces.get(index);
      removeFace(index);
      const v = old.v.map((x) => x === remove ? keep : x);
      if (new Set(v).size !== 3) {
        // This should be unreachable after the link-condition simulation.
        addFace(index);
        continue;
      }
      faces[index].v = v;
      faces[index].vt = old.vt.map((uv, corner) => old.v[corner] === remove ? bestUv(keep, uv) : uv);
      addFace(index);
    }
    triangleCount -= 2;
    collapses++;
    return true;
  };

  const maxPasses = opts.maxPasses ?? 80;
  const lengthScale = opts.lengthScale ?? 1;
  for (let pass = 0; pass < maxPasses && triangleCount > targetTriangles; pass++) {
    passes = pass + 1;
    const candidates = [];
    for (const [key, set] of edgeFaces) {
      if (set.size !== 2) continue;
      const [a, b] = key.split('_').map(Number);
      if (protectedSet.has(a) && protectedSet.has(b)) continue;
      const dx = positions[a * 3] - positions[b * 3];
      const dy = positions[a * 3 + 1] - positions[b * 3 + 1];
      const dz = positions[a * 3 + 2] - positions[b * 3 + 2];
      const length = Math.hypot(dx, dy, dz);
      candidates.push({ a, b, key, length: length * lengthScale });
    }
    candidates.sort((x, y) => x.length - y.length || x.key.localeCompare(y.key));
    let changed = false;
    for (const c of candidates) {
      if (triangleCount <= targetTriangles) break;
      if (!edgeFaces.has(c.key)) continue;
      const plan = canCollapse(c.a, c.b);
      if (!plan) continue;
      if (applyPlan(c.a, c.b, plan)) changed = true;
    }
    if (!changed) break;
  }

  const result = faces.filter((f) => f.active).map((f) => ({ v: f.v, vt: f.vt }));
  return { quads: result, triangles: triangleCount, collapses, passes };
}
