import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRTextureBasisu, KHRMeshQuantization, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize, dequantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import validator from 'gltf-validator';
import { collectLandmarks, parseBaseObj } from './parse-makehuman.mjs';
import { applyRecipe, computeSmoothNormals, computeTangents, packPrimitive, quadsOfGroups, buildAnatomicalProtection } from './build-mesh.mjs';
import { simplifyOriginalVertices } from './simplify.mjs';
import { fitNativeEyes, auditNativeEyes } from './eyes.mjs';
import { buildTextures } from './build-textures.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const CACHE = join(ROOT, 'tools/cache/makehuman');
const SKINS = join(ROOT, 'tools/cache/skins');
const PUBLIC = join(ROOT, 'public/assets/humans');
const EYE_OBJ = join(CACHE, '3dobjs/low-poly-eyes.obj');
const EYE_PROXY = join(CACHE, 'eyes/low-poly/low-poly.mhclo');

function triangleCount(quads) {
  return quads.reduce((sum, q) => sum + Math.max(0, q.v.length - 2), 0);
}

function signedVolume(positions, quads) {
  let volume = 0;
  for (const q of quads) {
    for (let k = 1; k < q.v.length - 1; k++) {
      const ids = [q.v[0], q.v[k], q.v[k + 1]];
      const p = ids.map((i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
      volume += (
        p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) -
        p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) +
        p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])
      ) / 6;
    }
  }
  return volume;
}

function topologyAudit(quads) {
  const edges = new Map();
  const faceKeys = new Set();
  let duplicateFaces = 0;
  let degenerateFaces = 0;
  for (const q of quads) {
    if (new Set(q.v).size !== q.v.length) degenerateFaces++;
    const key = [...q.v].sort((a, b) => a - b).join('_');
    if (faceKeys.has(key)) duplicateFaces++;
    faceKeys.add(key);
    for (let k = 0; k < q.v.length; k++) {
      const a = q.v[k], b = q.v[(k + 1) % q.v.length];
      const edge = a < b ? `${a}_${b}` : `${b}_${a}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  const edgeCounts = [...edges.values()];
  return {
    faces: quads.length,
    triangles: triangleCount(quads),
    degenerateFaces,
    duplicateFaces,
    boundaryEdges: edgeCounts.filter((n) => n === 1).length,
    nonManifoldEdges: edgeCounts.filter((n) => n > 2).length,
  };
}

function auditBodyLod(quads, sourceQuads, positions, lodZeroIds) {
  const sourceIds = new Set(sourceQuads.flatMap((q) => q.v));
  const uvCandidates = new Map();
  for (const q of sourceQuads) {
    for (let k = 0; k < q.v.length; k++) {
      if (!uvCandidates.has(q.v[k])) uvCandidates.set(q.v[k], new Set());
      uvCandidates.get(q.v[k]).add(q.vt[k]);
    }
  }
  let invalidSourceIds = 0;
  let invalidUvAssociations = 0;
  let nonFinitePositions = 0;
  const ids = new Set();
  for (const q of quads) {
    for (let k = 0; k < q.v.length; k++) {
      const v = q.v[k], vt = q.vt[k];
      ids.add(v);
      if (!sourceIds.has(v)) invalidSourceIds++;
      if (!uvCandidates.get(v)?.has(vt)) invalidUvAssociations++;
      if (![positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]].every(Number.isFinite)) nonFinitePositions++;
    }
  }
  const report = {
    sourceVertices: ids.size,
    sourceIdSubsetOfLod0: lodZeroIds ? [...ids].every((id) => lodZeroIds.has(id)) : true,
    invalidSourceIds,
    invalidUvAssociations,
    nonFinitePositions,
    signedVolume: signedVolume(positions, quads),
    topology: topologyAudit(quads),
  };
  if (invalidSourceIds || invalidUvAssociations || nonFinitePositions || !report.sourceIdSubsetOfLod0) {
    throw new Error(`mapa de origem inválido no LOD: ${JSON.stringify(report)}`);
  }
  return report;
}

function makeAccessor(doc, name, array, type) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer('geometry');
  return doc.createAccessor(name, buffer).setType(type).setArray(array);
}

function addPrimitive(doc, mesh, packed, material, name, extras, withTangents = false) {
  const primitive = doc.createPrimitive()
    .setAttribute('POSITION', makeAccessor(doc, `${name}_position`, packed.position, 'VEC3'))
    .setAttribute('NORMAL', makeAccessor(doc, `${name}_normal`, packed.normal, 'VEC3'))
    .setAttribute('TEXCOORD_0', makeAccessor(doc, `${name}_uv`, packed.uv, 'VEC2'))
    .setAttribute('_MH_VERTEX_ID', makeAccessor(doc, `${name}_source_id`, packed.baseVertexId, 'SCALAR'))
    .setIndices(makeAccessor(doc, `${name}_indices`, packed.indices, 'SCALAR'))
    .setMaterial(material)
    .setExtras(extras);
  if (withTangents) {
    primitive.setAttribute('TANGENT', makeAccessor(doc, `${name}_tangent`, computeTangents(packed), 'VEC4'));
  }
  mesh.addPrimitive(primitive);
  return primitive;
}

function makeTexture(doc, name, bytes) {
  return doc.createTexture(name).setImage(bytes).setMimeType('image/ktx2');
}

function makeMaterials(doc, variant, textures) {
  const skin = doc.createMaterial(`${variant}_skin_pbr`)
    .setBaseColorFactor([1, 1, 1, 1])
    .setBaseColorTexture(textures[`skin_${variant}`])
    .setNormalTexture(textures[`normal_${variant}`])
    .setNormalScale(variant === 'male' ? 0.55 : 0.45)
    .setMetallicFactor(0)
    .setRoughnessFactor(variant === 'male' ? 0.58 : 0.55)
    .setDoubleSided(false);
  const eye = doc.createMaterial(`${variant}_native_eye_pbr`)
    .setBaseColorFactor([1, 1, 1, 1])
    .setBaseColorTexture(textures.eye_brown)
    .setMetallicFactor(0)
    .setRoughnessFactor(0.24)
    .setDoubleSided(false);
  return { skin, eye };
}

async function auditExportedGlb(io, glb, expectedPrimitives) {
  const doc = await io.readBinary(glb);
  // NodeIO exposes quantized integer arrays verbatim. Dequantize a diagnostic
  // copy so position/UV errors can be measured in the same units as the source.
  await doc.transform(dequantize());
  const meshes = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION')?.getArray();
      const normal = primitive.getAttribute('NORMAL')?.getArray();
      const uv = primitive.getAttribute('TEXCOORD_0')?.getArray();
      const tangent = primitive.getAttribute('TANGENT')?.getArray();
      const source = primitive.getAttribute('_MH_VERTEX_ID')?.getArray();
      const indices = primitive.getIndices()?.getArray();
      if (!position || !normal || !uv || !source || !indices) throw new Error(`primitive incompleta: ${mesh.getName()}`);
      const vertexCount = position.length / 3;
      let invalidSourceIds = 0;
      let invalidIndices = 0;
      let invalidUv = 0;
      let invalidUvRange = 0;
      let invalidNormals = 0;
      let invalidTangents = 0;
      const triangles = [];
      let volume = 0;
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i];
        if (!Number.isInteger(index) || index < 0 || index >= vertexCount) {
          invalidIndices++;
          continue;
        }
        const id = source[index];
        if (!Number.isFinite(id) || id < 0 || !Number.isInteger(id)) invalidSourceIds++;
        const u = uv[index * 2], v = uv[index * 2 + 1];
        if (!Number.isFinite(u) || !Number.isFinite(v)) invalidUv++;
        else if (u < -1e-5 || u > 1 + 1e-5 || v < -1e-5 || v > 1 + 1e-5) invalidUvRange++;
        if (![normal[index * 3], normal[index * 3 + 1], normal[index * 3 + 2]].every(Number.isFinite)) invalidNormals++;
        if (tangent && ![tangent[index * 4], tangent[index * 4 + 1], tangent[index * 4 + 2], tangent[index * 4 + 3]].every(Number.isFinite)) invalidTangents++;
      }
      for (let i = 0; i < indices.length; i += 3) {
        const ids = [indices[i], indices[i + 1], indices[i + 2]];
        if (ids.some((id) => !Number.isInteger(id) || id < 0 || id >= vertexCount)) continue;
        triangles.push({ v: ids.map((id) => source[id]), vt: [0, 0, 0] });
        const p = ids.map((id) => [position[id * 3], position[id * 3 + 1], position[id * 3 + 2]]);
        volume += (
          p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) -
          p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) +
          p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])
        ) / 6;
      }
      const expected = expectedPrimitives.get(mesh.getName());
      let sourceMap = null;
      if (expected) {
        let sourceIdMismatches = 0;
        let maxPositionError = 0;
        let maxUvError = 0;
        for (let i = 0; i < vertexCount; i++) {
          if (source[i] !== expected.packed.baseVertexId[i]) sourceIdMismatches++;
          for (let axis = 0; axis < 3; axis++) {
            maxPositionError = Math.max(maxPositionError, Math.abs(position[i * 3 + axis] - expected.packed.position[i * 3 + axis]));
          }
          for (let axis = 0; axis < 2; axis++) {
            maxUvError = Math.max(maxUvError, Math.abs(uv[i * 2 + axis] - expected.packed.uv[i * 2 + axis]));
          }
        }
        sourceMap = {
          sourceIdMismatches,
          maxPositionError,
          maxUvError,
          exactSourceIds: sourceIdMismatches === 0,
          withinQuantizationTolerance: maxPositionError < 0.001 && maxUvError < 0.001,
        };
      }
      meshes.push({
        name: mesh.getName(),
        vertices: vertexCount,
        triangles: indices.length / 3,
        sourceVertices: new Set(source).size,
        invalidSourceIds,
        invalidIndices,
        invalidUv,
        invalidUvRange,
        invalidNormals,
        invalidTangents,
        signedVolume: volume,
        hasTangents: Boolean(tangent),
        sourceMap,
        topology: topologyAudit(triangles),
      });
    }
  }
  return meshes;
}

async function exportVariant(variant, recipe, base, textureReport, options) {
  const spec = recipe.variants[variant];
  const sourceScale = recipe.source.scaleToMeters;
  const applied = applyRecipe(base, spec, CACHE + '/targets', { scaleToMeters: sourceScale });
  const landmarks = collectLandmarks(base.groups);
  const body0 = quadsOfGroups(base, ['body']);
  const eye = fitNativeEyes({ objPath: EYE_OBJ, proxyPath: EYE_PROXY, bodyPositions: applied.positions, sourceScale });
  const eyeAudit = auditNativeEyes(eye);
  if (!eyeAudit.positionsFinite || eyeAudit.invalidUvIndices || eyeAudit.invalidSourceVertexIds ||
      !eyeAudit.sourceTopologyPreserved || eyeAudit.topology.nonManifoldEdges ||
      eyeAudit.topology.duplicateFaces || eyeAudit.topology.degenerateFaces) {
    throw new Error(`olhos nativos inválidos: ${JSON.stringify(eyeAudit)}`);
  }
  const eyeNormals = computeSmoothNormals(eye.quads, eye.positions);
  const eyePacked = packPrimitive(eye.quads, eye.positions, eyeNormals, eye.uvs, { sourceVertexIds: eye.sourceVertexIds });
  const eyeTriangles = eyePacked.triangleCount;

  const doc = new Document();
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  if (options.compress) doc.createExtension(EXTMeshoptCompression).setRequired(true);
  const textures = {
    [`skin_${variant}`]: makeTexture(doc, `skin_${variant}`, readFileSync(join(PUBLIC, `textures/skin_${variant}.ktx2`))),
    [`normal_${variant}`]: makeTexture(doc, `normal_${variant}`, readFileSync(join(PUBLIC, `textures/normal_${variant}.ktx2`))),
    eye_brown: makeTexture(doc, 'eye_brown', readFileSync(join(PUBLIC, 'textures/eye_brown.ktx2'))),
  };
  const materials = makeMaterials(doc, variant, textures);
  const scene = doc.createScene(`Invoy_${variant}`);
  const root = doc.createNode(variant);
  scene.addChild(root);

  const bodyIds = new Set(body0.flatMap((q) => q.v));
  const groundY = Math.min(...[...bodyIds].map((i) => applied.positions[i * 3 + 1]));
  root.setTranslation([0, -groundY, 0]);
  root.setExtras({ source: 'MakeHuman hm08 CC0', units: 'meters', groundOffsetY: -groundY });

  const lodReports = [];
  const expectedPrimitives = new Map();
  let lodZeroIds = null;
  for (let level = 0; level < recipe.lods.length; level++) {
    const lodSpec = recipe.lods[level];
    let bodyQuads;
    let simplification = null;
    if (level === 0) bodyQuads = body0;
    else {
      const protection = buildAnatomicalProtection(base, applied.positions, landmarks, level);
      const bodyTarget = Math.max(100, lodSpec.targetTris - eyeTriangles);
      const candidate = simplifyOriginalVertices(body0, applied.positions, protection, bodyTarget, { maxPasses: 80, uvs: base.uvs });
      bodyQuads = candidate.quads;
      simplification = { collapses: candidate.collapses, protectedVertices: protection.size };
    }
    const sourceAudit = auditBodyLod(bodyQuads, body0, applied.positions, lodZeroIds);
    if (level === 0) lodZeroIds = new Set(body0.flatMap((q) => q.v));
    const bodyNormals = computeSmoothNormals(bodyQuads, applied.positions);
    const bodyPacked = packPrimitive(bodyQuads, applied.positions, bodyNormals, base.uvs);
    expectedPrimitives.set(`${variant}_body_LOD${level}`, { packed: bodyPacked });
    const bodyMesh = doc.createMesh(`${variant}_body_LOD${level}`);
    addPrimitive(doc, bodyMesh, bodyPacked, materials.skin, `${variant}_body_LOD${level}`, {
      part: 'body', lod: level, sourceVertexDomain: 'makehuman-hm08',
    }, true);
    expectedPrimitives.set(`${variant}_eyes_LOD${level}`, { packed: eyePacked });
    const eyeMesh = doc.createMesh(`${variant}_eyes_LOD${level}`);
    addPrimitive(doc, eyeMesh, eyePacked, materials.eye, `${variant}_eyes_LOD${level}`, {
      part: 'eyes', lod: level, sourceVertexDomain: 'makehuman-native-eye-low-poly',
    });
    const lodNode = doc.createNode(`${variant}_LOD${level}`);
    lodNode.setMesh(bodyMesh);
    // A second node carries the eye primitive while sharing the same LOD
    // transform. The inspection scene groups these two nodes by LOD extras.
    const eyeNode = doc.createNode(`${variant}_eyes_node_LOD${level}`);
    eyeNode.setMesh(eyeMesh);
    root.addChild(lodNode);
    root.addChild(eyeNode);
    lodNode.setExtras({ part: 'body', lod: level, distance: [0, 2.5, 5, 9][level] });
    eyeNode.setExtras({ part: 'eyes', lod: level, distance: [0, 2.5, 5, 9][level] });

    const audit = topologyAudit(bodyQuads);
    lodReports.push({
      lod: level,
      name: lodSpec.name,
      targetTriangles: lodSpec.targetTris,
      bodyVertices: bodyPacked.vertexCount,
      bodyTriangles: bodyPacked.triangleCount,
      eyeVertices: eyePacked.vertexCount,
      eyeTriangles: eyeTriangles,
      totalTriangles: bodyPacked.triangleCount + eyeTriangles,
      sourceVertices: new Set(bodyPacked.baseVertexId).size,
      protectedVertices: simplification?.protectedVertices ?? 0,
      simplification,
      sourceAudit,
      volume: signedVolume(applied.positions, bodyQuads),
      topology: audit,
    });
    console.log(`  ${variant} ${lodSpec.name}: body ${bodyPacked.triangleCount}, eyes ${eyeTriangles}, total ${bodyPacked.triangleCount + eyeTriangles}`);
  }

  if (options.compress) {
    await MeshoptEncoder.ready;
    // Keep positions, UVs and source IDs lossless. Only normal frames are
    // quantized; Meshopt's FILTER mode then compresses the remaining float
    // streams without changing the anatomical coordinates or source mapping.
    // This also avoids node-space position transforms that make LOD audits
    // harder to verify and can move proxy/eye placement unintentionally.
    await doc.transform(
      quantize({ pattern: /^(NORMAL|TANGENT)$/, quantizeNormal: 10 }),
    );
    // glTF-Transform 4.5 only infers this extension from POSITION in some
    // paths. NORMAL/TANGENT quantization still requires it explicitly.
    doc.createExtension(KHRMeshQuantization).setRequired(true);
    doc.createExtension(EXTMeshoptCompression).setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  }
  const io = new NodeIO()
    .registerExtensions([KHRTextureBasisu, KHRMeshQuantization, EXTMeshoptCompression])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const glb = await io.writeBinary(doc);
  const modelPath = join(PUBLIC, `models/${variant}.glb`);
  writeFileSync(modelPath, glb);
  if (options.compress) await MeshoptDecoder.ready;
  const glbAudit = await auditExportedGlb(io, glb, expectedPrimitives);
  const validation = await validator.validateBytes(new Uint8Array(glb), { uri: `${variant}.glb` });
  return {
    variant,
    label: spec.label,
    model: `assets/humans/models/${variant}.glb`,
    bytes: glb.length,
    groundOffsetY: -groundY,
    lods: lodReports,
    targets: applied.applied,
    skippedTargets: applied.skipped,
    eyeAudit: {
      source: 'native MakeHuman low-poly OBJ + .mhclo proxy',
      vertices: eye.positions.length / 3,
      quads: eye.quads.length,
      bindings: eye.bindings.length,
      ...eyeAudit,
    },
    glbAudit,
    validation: {
      errors: validation.issues.numErrors,
      warnings: validation.issues.numWarnings,
      infos: validation.issues.numInfos,
      messages: validation.issues.messages,
    },
    textures: textureReport,
  };
}

export async function exportHumans(options = {}) {
  const recipe = JSON.parse(readFileSync(join(ROOT, 'tools/humans/recipe.json'), 'utf8'));
  const base = parseBaseObj(join(CACHE, '3dobjs/base.obj'));
  mkdirSync(join(PUBLIC, 'models'), { recursive: true });
  mkdirSync(join(PUBLIC, 'textures'), { recursive: true });
  const textureReport = await buildTextures(SKINS, join(PUBLIC, 'textures'), { reuse: Boolean(options.reuseTextures) });
  const variants = [];
  for (const variant of Object.keys(recipe.variants)) variants.push(await exportVariant(variant, recipe, base, textureReport, options));
  const manifest = {
    schema: 1,
    generatedBy: 'tools/humans/export-humans.mjs',
    source: recipe.source,
    units: 'meters',
    coordinateSystem: '+X character left, +Y up, +Z forward',
    vertexMap: '_MH_VERTEX_ID preserves the original source vertex index for every packed vertex',
    eyePolicy: 'native MakeHuman low-poly eye OBJ and .mhclo binding; no procedural spheres',
    variants,
  };
  writeFileSync(join(PUBLIC, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${variants.length} human GLBs and manifest to ${PUBLIC}`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  await exportHumans({
    compress: !process.argv.includes('--no-compress'),
    reuseTextures: process.argv.includes('--reuse-textures'),
  });
}
