/**
 * Topology-aware cluster decimation for quad meshes.
 *
 * Every output vertex is a REPRESENTATIVE ORIGINAL MakeHuman vertex (never a
 * synthesized average), so all LODs remain in the exact same morph/rig vertex
 * index domain as LOD0. The original `vt` UV corner indices are carried through
 * unchanged, so UV seams and texture alignment are exact at every LOD.
 *
 * Protected anatomical regions (face, fingers, feet, joints) receive a finer
 * effective cell size via a coordinate warp, preserving their edge loops longer.
 */
export function clusterDecimate(quads, positions, protectedSet, targetTris, opts = {}) {
  const warp = opts.warp ?? 1.6;
  const minCell = opts.minCell ?? 0.008;

  // Determine the cell size that brings the quad count closest to targetQuads.
  const countForCell = (cell) => {
    const clusterOf = new Map();
    const repOf = new Map();
    for (let v = 0; v < positions.length / 3; v++) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
      const s = protectedSet.has(v) ? warp : 1;
      const key = `${Math.floor((x * s) / cell)}_${Math.floor((y * s) / cell)}_${Math.floor((z * s) / cell)}`;
      clusterOf.set(v, key);
      const e = repOf.get(key);
      if (!e) repOf.set(key, { v, x: x * s, y: y * s, z: z * s });
    }
    const reps = new Map();
    for (const [key, e] of repOf) reps.set(key, e.v);

    const seen = new Set();
    let quadCount = 0;
    let triFaceCount = 0;
    let triangleCount = 0;
    const faces = [];
    for (const q of quads) {
      const cids = q.v.map((v) => reps.get(clusterOf.get(v)));
      const distinct = [...new Set(cids)];
      if (distinct.length < 3) continue;
      const sorted = [...distinct].sort((a, b) => a - b);
      const fkey = sorted.join('_');
      if (seen.has(fkey)) continue;
      seen.add(fkey);

      if (distinct.length === 4) {
        // Keep the original UV corner indices for each representative vertex.
        const uvMap = new Map();
        for (let k = 0; k < 4; k++) if (!uvMap.has(cids[k])) uvMap.set(cids[k], q.vt[k]);
        faces.push({ v: cids, vt: cids.map((c) => uvMap.get(c)) });
        quadCount++;
        triangleCount += 2;
      } else {
        // 3 distinct cluster IDs in a 4-cycle: first-occurrence order in cyclic
        // order preserves the original CCW winding.
        const uvMap = new Map();
        for (let k = 0; k < 4; k++) if (!uvMap.has(cids[k])) uvMap.set(cids[k], q.vt[k]);
        const tv = [], tvt = [];
        for (let k = 0; k < 4; k++) {
          if (!tv.includes(cids[k])) { tv.push(cids[k]); tvt.push(uvMap.get(cids[k])); }
        }
        faces.push({ v: tv, vt: tvt });
        triFaceCount++;
        triangleCount += 1;
      }
    }
    return { faces, quadCount, triFaceCount, triangleCount, clusters: clusterOf.size };
  };

  // Binary search on cell size (larger cell → fewer faces).
  let lo = minCell;
  let hi = 0.6;
  let best = null;
  for (let i = 0; i < 22; i++) {
    const mid = Math.sqrt(lo * hi);
    const cand = countForCell(mid);
    const score = cand.triangleCount;
    if (!best || Math.abs(score - targetTris) < Math.abs(best.triangleCount - targetTris)) best = { ...cand, cell: mid };
    if (score > targetTris) lo = mid;
    else hi = mid;
  }
  return best;
}
