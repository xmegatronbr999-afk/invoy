import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { collectLandmarks, parseTarget, resolveMacroTargetAudit } from './parse-makehuman.mjs';

const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

/**
 * Apply the recipe's parametric MakeHuman targets to the hm08 base positions.
 * Returns positions in meters (MakeHuman uses decimeters → ×0.1) plus the list
 * of applied target weights for the audit report.
 */
export function applyRecipe(base, recipe, targetsDir, options = {}) {
  const n = base.positions.length;
  const scale = options.scaleToMeters ?? 0.1;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error(`escala de exportação inválida: ${scale}`);
  const pos = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = base.positions[i][0];
    pos[i * 3 + 1] = base.positions[i][1];
    pos[i * 3 + 2] = base.positions[i][2];
  }

  const macroAudit = resolveMacroTargetAudit(recipe.macro, targetsDir);
  const details = Array.isArray(recipe.details) ? recipe.details : [];
  const targets = [
    ...macroAudit.targets,
    ...details.map((d) => ({ file: d.file, weight: d.weight, required: true })),
  ];

  const applied = [];
  for (const t of targets) {
    const path = join(targetsDir, t.file);
    if (!existsSync(path)) throw new Error(`target obrigatório ausente: ${t.file}`);
    const weight = Number(t.weight);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw new Error(`peso inválido para ${t.file}: ${t.weight}`);
    }
    const deltas = parseTarget(path);
    for (const [idx, d] of deltas) {
      if (idx >= n) throw new Error(`target ${t.file} referencia vértice inexistente: ${idx}`);
      pos[idx * 3] += d[0] * weight;
      pos[idx * 3 + 1] += d[1] * weight;
      pos[idx * 3 + 2] += d[2] * weight;
    }
    applied.push({ file: t.file, weight, vertices: deltas.size, required: Boolean(t.required) });
  }

  for (let i = 0; i < pos.length; i++) pos[i] *= scale;
  return { positions: pos, applied, skipped: macroAudit.skipped, scaleToMeters: scale };
}

/** Merge all quads of the given group names into one list of indexed quads. */
export function quadsOfGroups(base, groupNames) {
  const allowed = new Set(groupNames);
  const out = [];
  for (const g of base.groups) {
    if (!allowed.has(g.group)) continue;
    for (const q of g.quads) {
      out.push({
        v: q.map((c) => c.v),
        vt: q.map((c) => c.vt),
      });
    }
  }
  return out;
}

/**
 * Protected vertices (anatomical landmarks, face, hands, feet) keep their
 * original edge loops through LOD1/LOD2 so future morph targets, facial rigs
 * and finger articulation remain viable.
 */
export function buildProtection(positions, landmarks, level) {
  const protectedSet = new Set();
  // All MakeHuman joint marker vertices are hard-locked across all LODs.
  for (const ids of Object.values(landmarks)) for (const i of ids) protectedSet.add(i);

  if (level <= 2) {
    for (let i = 0; i < positions.length / 3; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      // face / head (eyes, nose, lips, ears)
      if (y > 0.60 && z > 0.02) protectedSet.add(i);
      // hands & fingers
      if (Math.abs(x) > 0.37 && y > 0.12 && y < 0.36) protectedSet.add(i);
      // feet & toes
      if (y < -0.70) protectedSet.add(i);
    }
  }
  if (level === 3) {
    // Keep face landmarks/hands lightly protected even at the furthest LOD.
    for (let i = 0; i < positions.length / 3; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      if (y > 0.62 && z > 0.08 && Math.abs(x) < 0.13) protectedSet.add(i); // face core
    }
  }
  return protectedSet;
}

/**
 * Build a compact anatomical protection set on the *body* vertices.
 *
 * MakeHuman joint helpers are separate OBJ vertices, so their indices cannot
 * simply be inserted into the body protection set. Project each joint center
 * to the nearest body vertices instead. Higher LODs retain fewer neighbors,
 * while every joint still has a representative original body vertex.
 */
export function buildAnatomicalProtection(base, positions, landmarks, level) {
  const bodyIds = new Set();
  for (const q of quadsOfGroups(base, ['body'])) for (const v of q.v) bodyIds.add(v);
  const protectedSet = new Set();
  const radius = level <= 1 ? 0.012 : level === 2 ? 0.006 : 0;
  const cap = level <= 1 ? 24 : level === 2 ? 8 : 1;
  const ids = [...bodyIds];
  for (const jointIds of Object.values(landmarks)) {
    if (!jointIds.length) continue;
    const center = [0, 0, 0];
    for (const i of jointIds) {
      center[0] += positions[i * 3] / jointIds.length;
      center[1] += positions[i * 3 + 1] / jointIds.length;
      center[2] += positions[i * 3 + 2] / jointIds.length;
    }
    const nearby = ids.map((id) => {
      const dx = positions[id * 3] - center[0];
      const dy = positions[id * 3 + 1] - center[1];
      const dz = positions[id * 3 + 2] - center[2];
      return { id, distance: dx * dx + dy * dy + dz * dz };
    }).sort((a, b) => a.distance - b.distance || a.id - b.id);
    let count = 0;
    for (const entry of nearby) {
      if (count >= cap) break;
      if (count > 0 && entry.distance > radius * radius) break;
      protectedSet.add(entry.id);
      count++;
    }
  }
  return protectedSet;
}

/**
 * Quad-preserving 2×2 → 1 coarsening.
 *
 * For a regular valence-4 vertex c surrounded by 4 quads, replaces those 4
 * quads with the single quad formed by their 4 diagonal opposite corners.
 * Every surviving vertex is an ORIGINAL MakeHuman base vertex (never a new
 * averaged/synthesized vertex), so all LODs share the exact same indexing
 * domain as LOD0 and accept the same MakeHuman morph target deltas.
 */
export function coarsenQuads(quads, positions, protectedSet, targetQuads, maxPasses = 60) {
  let current = quads.map((q) => ({ v: [...q.v], vt: [...q.vt] }));

  for (let pass = 0; pass < maxPasses && current.length > targetQuads; pass++) {
    const incident = new Map(); // vertex → Set<quadIndex>
    const edgeCount = new Map();
    for (let qi = 0; qi < current.length; qi++) {
      const q = current[qi];
      for (const v of q.v) {
        let s = incident.get(v);
        if (!s) { s = new Set(); incident.set(v, s); }
        s.add(qi);
      }
      for (let k = 0; k < 4; k++) {
        const e = edgeKey(q.v[k], q.v[(k + 1) % 4]);
        edgeCount.set(e, (edgeCount.get(e) ?? 0) + 1);
      }
    }

    const candidates = [];
    for (const [center, qSet] of incident) {
      if (protectedSet.has(center) || qSet.size !== 4) continue;
      const qi = [...qSet];
      // The 4 quads must form a closed fan around center: each adjacent pair
      // shares one spoke edge (center, neighbor).
      const spokes = new Set();
      let valid = true;
      const quadCorners = [];
      for (const idx of qi) {
        const q = current[idx];
        const ci = q.v.indexOf(center);
        if (ci < 0) { valid = false; break; }
        const prev = q.v[(ci + 3) % 4];
        const next = q.v[(ci + 1) % 4];
        const diag = q.v[(ci + 2) % 4];
        spokes.add(prev);
        spokes.add(next);
        quadCorners.push({ prev, next, diag, vtDiag: q.vt[(ci + 2) % 4], vtPrev: q.vt[(ci + 3) % 4], vtNext: q.vt[(ci + 1) % 4], qi: idx });
      }
      if (!valid || spokes.size !== 4) continue;

      // Order the 4 quads cyclically around center.
      quadCorners.sort((a, b) => {
        // Shared spoke: a.next === b.prev means b follows a around the fan.
        if (a.next === b.prev) return -1;
        if (b.next === a.prev) return 1;
        return 0;
      });
      const ordered = quadCorners;
      const chainOK = ordered.every((q, k) => ordered[(k + 1) % 4].prev === q.next);
      if (!chainOK) continue;

      const ring = ordered.map((q) => q.next); // 4 mid-edge vertices
      const diags = ordered.map((q) => q.diag); // 4 diagonal corners
      const involved = [center, ...ring, ...diags];
      if (involved.some((v) => protectedSet.has(v))) continue;
      if (new Set(involved).size !== 9) continue;

      // Resulting quad uses the 4 diagonal corners; check its edges are clean.
      const newEdges = [];
      for (let k = 0; k < 4; k++) newEdges.push(edgeKey(diags[k], diags[(k + 1) % 4]));
      if (new Set(newEdges).size !== 4) continue;
      if (newEdges.some((e) => (edgeCount.get(e) ?? 0) > 2)) continue;

      // Verify the new quad keeps the same outward orientation as the 4 quads
      // it replaces (flip if the fan ordering was reversed).
      const a = diags[0] * 3, b = diags[1] * 3, c = diags[2] * 3;
      const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
      const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
      const newN = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      let refN = [0, 0, 0];
      for (const q of ordered) {
        const qa = q.prev * 3, qb = center * 3, qc = q.next * 3;
        const f1 = [positions[qb] - positions[qa], positions[qb + 1] - positions[qa + 1], positions[qb + 2] - positions[qa + 2]];
        const f2 = [positions[qc] - positions[qa], positions[qc + 1] - positions[qa + 1], positions[qc + 2] - positions[qa + 2]];
        refN[0] += f1[1] * f2[2] - f1[2] * f2[1];
        refN[1] += f1[2] * f2[0] - f1[0] * f2[2];
        refN[2] += f1[0] * f2[1] - f1[1] * f2[0];
      }
      const dot = newN[0] * refN[0] + newN[1] * refN[1] + newN[2] * refN[2];
      const flip = dot < 0;

      candidates.push({ center, qi: ordered.map((q) => q.qi), diags: flip ? [...diags].reverse() : diags, vtDiags: flip ? [...ordered.map((q) => q.vtDiag)].reverse() : ordered.map((q) => q.vtDiag) });
    }

    if (!candidates.length) break;
    // Coarsen in spatial order for determinism, accepting non-overlapping patches.
    candidates.sort((a, b) => a.center - b.center);
    const consumedVerts = new Set();
    const consumedQuads = new Set();
    const replacements = [];
    for (const c of candidates) {
      if (c.qi.some((i) => consumedQuads.has(i))) continue;
      if ([c.center, ...c.diags].some((v) => consumedVerts.has(v))) continue;
      for (const i of c.qi) consumedQuads.add(i);
      consumedVerts.add(c.center);
      for (const v of c.diags) consumedVerts.add(v);
      replacements.push(c);
      if (current.length - replacements.length * 3 <= targetQuads) break;
    }
    if (!replacements.length) break;

    const next = current.filter((_, i) => !consumedQuads.has(i));
    for (const c of replacements) {
      // Preserve cyclic winding from the first original quad.
      next.push({ v: [...c.diags], vt: [...c.vtDiags] });
    }
    current = next;
  }
  return current;
}

/** Build the 4 LOD quad sets progressively from LOD0. */
export function buildQuadLODs(base, positions, landmarks, lodSpecs) {
  const body0 = quadsOfGroups(base, ['body']);
  const out = [{ name: lodSpecs[0].name, quads: body0 }];
  for (let i = 1; i < lodSpecs.length; i++) {
    const target = Math.round(body0.length * lodSpecs[i].keepQuads);
    const prot = buildProtection(positions, landmarks, i);
    const q = coarsenQuads(out[i - 1].quads, positions, prot, target);
    out.push({ name: lodSpecs[i].name, quads: q });
  }
  return out;
}

/** Compute area-weighted smooth vertex normals keyed by ORIGINAL base vertex id. */
export function computeSmoothNormals(quads, positions) {
  const acc = new Float64Array(positions.length);
  for (const q of quads) {
    // Use exactly the same fan triangulation as packPrimitive. The previous
    // cyclic loop added two phantom triangles for every quad and over-weighted
    // some corners, which made the exported lighting differ from the source.
    for (let k = 1; k < q.v.length - 1; k++) {
      const ids = [q.v[0], q.v[k], q.v[k + 1]];
      const a = ids[0] * 3, b = ids[1] * 3, c = ids[2] * 3;
      const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2];
      const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      for (const vi of ids) {
        acc[vi * 3] += nx;
        acc[vi * 3 + 1] += ny;
        acc[vi * 3 + 2] += nz;
      }
    }
  }
  const norm = new Float32Array(positions.length);
  for (let i = 0; i < positions.length / 3; i++) {
    const x = acc[i * 3], y = acc[i * 3 + 1], z = acc[i * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    // MakeHuman base winding gives inward-facing normals on some groups; the
    // body group is outward — verified by radial dot test in audit.
    norm[i * 3] = x / l;
    norm[i * 3 + 1] = y / l;
    norm[i * 3 + 2] = z / l;
  }
  return norm;
}

/**
 * Pack quads into glTF-ready typed arrays. UV seams become duplicated vertices
 * (position + uv pairs), while `_MH_VERTEX_ID` records the exact MakeHuman base
 * vertex index for every exported vertex so morph targets/rigging stay compatible.
 */
export function packPrimitive(quads, positions, normals, uvs, opts = {}) {
  const flipV = opts.flipV ?? true;
  const invertWinding = opts.invertWinding ?? false;
  const keyToIndex = new Map();
  const outPos = [];
  const outNorm = [];
  const outUV = [];
  const outBaseId = [];
  const indices = [];
  const sourceVertexIds = opts.sourceVertexIds ?? null;

  const getCorner = (v, vt) => {
    const key = `${v}:${vt}`;
    let idx = keyToIndex.get(key);
    if (idx === undefined) {
      idx = outPos.length / 3;
      keyToIndex.set(key, idx);
      outPos.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
      outNorm.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
      outUV.push(uvs[vt][0], flipV ? 1 - uvs[vt][1] : uvs[vt][1]);
      outBaseId.push(sourceVertexIds ? sourceVertexIds[v] : v);
    }
    return idx;
  };

  for (const q of quads) {
    const m = q.v.length;
    const ids = Array.from({ length: m }, (_, k) => getCorner(q.v[k], q.vt[k]));
    for (let k = 1; k < m - 1; k++) {
      if (!invertWinding) indices.push(ids[0], ids[k], ids[k + 1]);
      else indices.push(ids[0], ids[k + 1], ids[k]);
    }
  }

  return {
    position: new Float32Array(outPos),
    normal: new Float32Array(outNorm),
    uv: new Float32Array(outUV),
    // glTF 2.0 does not permit unsigned-int vertex attributes without a
    // quantization extension. Float32 represents every hm08/native eye index
    // exactly and keeps the custom _MH_VERTEX_ID validator-compatible.
    baseVertexId: new Float32Array(outBaseId),
    indices: new Uint32Array(indices),
    vertexCount: outPos.length / 3,
    triangleCount: indices.length / 3,
  };
}
/** Compute per-packed-vertex tangent frames from the exported triangle UVs. */
export function computeTangents(packed) {
  const count = packed.vertexCount;
  const tangent = new Float64Array(count * 3);
  const bitangent = new Float64Array(count * 3);
  const p = packed.position, n = packed.normal, uv = packed.uv, indices = packed.indices;
  for (let i = 0; i < indices.length; i += 3) {
    const ids = [indices[i], indices[i + 1], indices[i + 2]];
    const uvIds = ids.map((id) => id * 2);
    const du1x = uv[uvIds[1]] - uv[uvIds[0]], du1y = uv[uvIds[1] + 1] - uv[uvIds[0] + 1];
    const du2x = uv[uvIds[2]] - uv[uvIds[0]], du2y = uv[uvIds[2] + 1] - uv[uvIds[0] + 1];
    const determinant = du1x * du2y - du2x * du1y;
    if (Math.abs(determinant) < 1e-12) continue;
    const r = 1 / determinant;
    for (let corner = 0; corner < 3; corner++) {
      const id = ids[corner] * 3;
      const p0 = ids[0] * 3, p1 = ids[1] * 3, p2 = ids[2] * 3;
      const e1 = [p[p1] - p[p0], p[p1 + 1] - p[p0 + 1], p[p1 + 2] - p[p0 + 2]];
      const e2 = [p[p2] - p[p0], p[p2 + 1] - p[p0 + 1], p[p2 + 2] - p[p0 + 2]];
      const tx = (e1[0] * du2y - e2[0] * du1y) * r;
      const ty = (e1[1] * du2y - e2[1] * du1y) * r;
      const tz = (e1[2] * du2y - e2[2] * du1y) * r;
      const bx = (e2[0] * du1x - e1[0] * du2x) * r;
      const by = (e2[1] * du1x - e1[1] * du2x) * r;
      const bz = (e2[2] * du1x - e1[2] * du2x) * r;
      tangent[id] += tx; tangent[id + 1] += ty; tangent[id + 2] += tz;
      bitangent[id] += bx; bitangent[id + 1] += by; bitangent[id + 2] += bz;
    }
  }
  const out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const j = i * 3;
    const nx = n[j], ny = n[j + 1], nz = n[j + 2];
    let tx = tangent[j], ty = tangent[j + 1], tz = tangent[j + 2];
    const dot = nx * tx + ny * ty + nz * tz;
    tx -= nx * dot; ty -= ny * dot; tz -= nz * dot;
    let length = Math.hypot(tx, ty, tz);
    if (length < 1e-8) { tx = 1; ty = 0; tz = 0; length = 1; }
    tx /= length; ty /= length; tz /= length;
    const bx = bitangent[j], by = bitangent[j + 1], bz = bitangent[j + 2];
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    const w = cx * bx + cy * by + cz * bz < 0 ? -1 : 1;
    out[i * 4] = tx; out[i * 4 + 1] = ty; out[i * 4 + 2] = tz; out[i * 4 + 3] = w;
  }
  return out;
}

// Eyeballs are built by eyes.mjs from the native MakeHuman OBJ/proxy pair.
// Do not replace them with procedural spheres: the proxy preserves the native
// eye topology, UV islands, placement, and body-following bindings.
