import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Parser for the MakeHuman hm08 CC0 base mesh and its parametric .target files.
 *
 * OBJ vertex/texture indices are 1-based; MakeHuman target and proxy files use
 * 0-based vertex indices. Keeping that distinction explicit is essential for
 * preserving the original vertex domain when exporting glTF.
 */
export function parseBaseObj(filePath) {
  const lines = readFileSync(filePath, 'utf8').split('\n');
  const positions = [];
  const uvs = [];
  const groups = [];
  let current = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    switch (parts[0]) {
      case 'v':
        positions.push([+parts[1], +parts[2], +parts[3]]);
        break;
      case 'vt':
        uvs.push([+parts[1], +parts[2]]);
        break;
      case 'g':
        current = { group: parts.slice(1).join(' '), quads: [] };
        groups.push(current);
        break;
      case 'f': {
        if (!current) throw new Error('face before group in base.obj');
        const corners = parts.slice(1).map((p) => {
          const [v, vt] = p.split('/');
          return { v: +v - 1, vt: +vt - 1 };
        });
        if (corners.length !== 4) throw new Error(`non-quad face in group ${current.group}`);
        current.quads.push(corners);
        break;
      }
      default:
        break;
    }
  }
  return { positions, uvs, groups };
}

/** Parse a MakeHuman .target delta file into a sparse Map<baseVertexIndex, [dx,dy,dz]>. */
export function parseTarget(filePath) {
  const lines = readFileSync(filePath, 'utf8').split('\n');
  const deltas = new Map();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = line.split(/\s+/);
    if (p.length !== 4) throw new Error(`linha inválida em ${filePath}: ${line}`);
    const idx = +p[0];
    const dx = +p[1], dy = +p[2], dz = +p[3];
    if (!Number.isInteger(idx) || idx < 0 || ![dx, dy, dz].every(Number.isFinite)) {
      throw new Error(`índice/delta inválido em ${filePath}: ${line}`);
    }
    if (dx === 0 && dy === 0 && dz === 0) continue;
    deltas.set(idx, [dx, dy, dz]);
  }
  return deltas;
}

/** Collect landmark vertex indices from all `joint-*` groups. */
export function collectLandmarks(groups) {
  const landmarks = {};
  for (const g of groups) {
    if (!g.group.startsWith('joint-')) continue;
    const s = new Set();
    for (const q of g.quads) for (const c of q) s.add(c.v);
    landmarks[g.group.slice('joint-'.length)] = [...s].sort((a, b) => a - b);
  }
  return landmarks;
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v)));

function threeWay(value, minName, averageName, maxName) {
  const v = clamp01(value);
  const max = Math.max(0, v * 2 - 1);
  const min = Math.max(0, 1 - v * 2);
  return { [minName]: min, [averageName]: 1 - max - min, [maxName]: max };
}

function ageWeights(value) {
  const age = clamp01(value);
  if (age < 0.5) {
    const baby = Math.max(0, 1 - age * 5.333);
    const young = Math.max(0, (age - 0.1875) * 3.2);
    const child = Math.max(0, Math.min(1, 5.333 * age) - young);
    return { baby, child, young, old: 0 };
  }
  const old = Math.max(0, age * 2 - 1);
  return { baby: 0, child: 0, young: 1 - old, old };
}

function objectWeights(value, names, fallback = 0) {
  if (value && typeof value === 'object') {
    const out = Object.fromEntries(names.map((name) => [name, Math.max(0, Number(value[name] ?? fallback))]));
    const sum = Object.values(out).reduce((a, b) => a + b, 0);
    if (sum > 0) for (const name of names) out[name] /= sum;
    return out;
  }
  return Object.fromEntries(names.map((name) => [name, fallback]));
}

/**
 * Convert the recipe's continuous MakeHuman parameters to the same corner
 * weights used by human.py. The recipe deliberately stores scalars, not a
 * mixture of incompatible corner weights.
 */
export function deriveMacroFactors(macro) {
  const raceNames = ['caucasian', 'asian', 'african'];
  const genderNames = ['male', 'female'];
  const ageNames = ['baby', 'child', 'young', 'old'];
  const muscleNames = ['minmuscle', 'averagemuscle', 'maxmuscle'];
  const weightNames = ['minweight', 'averageweight', 'maxweight'];
  const heightNames = ['minheight', 'averageheight', 'maxheight'];
  const proportionNames = ['uncommonproportions', 'regularproportions', 'idealproportions'];
  const cupNames = ['mincup', 'averagecup', 'maxcup'];
  const firmnessNames = ['minfirmness', 'averagefirmness', 'maxfirmness'];

  const race = objectWeights(macro.race, raceNames, 1 / 3);
  let gender;
  if (macro.gender && typeof macro.gender === 'object') {
    gender = objectWeights(macro.gender, genderNames, 0.5);
  } else {
    const male = clamp01(macro.gender ?? 0.5);
    gender = { male, female: 1 - male };
  }

  return {
    race,
    gender,
    age: ageWeights(macro.age ?? 0.5),
    muscle: threeWay(macro.muscle ?? 0.5, ...muscleNames),
    weight: threeWay(macro.weight ?? 0.5, ...weightNames),
    height: threeWay(macro.height ?? 0.5, ...heightNames),
    bodyproportions: threeWay(macro.bodyproportions ?? 0.5, ...proportionNames),
    breastsize: threeWay(macro.breastsize ?? 0.5, ...cupNames),
    breastfirmness: threeWay(macro.breastfirmness ?? 0.5, ...firmnessNames),
    _names: { raceNames, genderNames, ageNames, muscleNames, weightNames, heightNames, proportionNames, cupNames, firmnessNames },
  };
}

function* product(combinations) {
  if (!combinations.length) {
    yield [];
    return;
  }
  const [first, ...rest] = combinations;
  for (const value of first.values) {
    for (const tail of product(rest)) yield [value, ...tail];
  }
}

function combinationsFor(factors, categories) {
  return categories.map((category) => {
    if (!factors[category]) throw new Error(`categoria de target ausente: ${category}`);
    return {
      category,
      values: Object.entries(factors[category]).filter(([, weight]) => weight > 1e-9),
    };
  });
}

/**
 * Resolve every non-zero macro target using the MakeHuman dependency rules.
 *
 * MakeHuman's target crawler only registers files that exist. In particular,
 * the CC0 distribution omits several "average"/base targets; those are not
 * errors and must not be replaced with a different target. Existing files are
 * retained even when their payload has zero data rows (for example the
 * universal male average target), because that is valid MakeHuman data.
 */
export function resolveMacroTargetAudit(macro, targetsDir) {
  const f = deriveMacroFactors(macro);
  const n = f._names;
  const out = [];
  const skipped = [];

  const add = (relative, _tokens, weight) => {
    if (weight <= 1e-9) return;
    if (!existsSync(join(targetsDir, relative))) {
      // MakeHuman's target crawler registers only files that exist. Missing
      // average/base targets are therefore intentional no-ops, not a reason to
      // substitute another shape. Detail targets are handled separately and
      // remain mandatory in applyRecipe().
      skipped.push({ file: relative, weight, required: false, reason: 'absent optional CC0 target; MakeHuman no-op' });
      return;
    }
    out.push({ file: relative, weight });
  };

  // macrodetails/<race>-<gender>-<age>.target
  for (const combo of product(combinationsFor(f, ['race', 'gender', 'age']))) {
    const [race, gender, age] = combo;
    add(`macrodetails/${race[0]}-${gender[0]}-${age[0]}.target`, [race[0], gender[0], age[0]], race[1] * gender[1] * age[1]);
  }

  // macrodetails/universal-<gender>-<age>-<muscle>-<weight>.target
  for (const combo of product(combinationsFor(f, ['gender', 'age', 'muscle', 'weight']))) {
    const [gender, age, muscle, weight] = combo;
    add(`macrodetails/universal-${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}.target`, [gender[0], age[0], muscle[0], weight[0]], gender[1] * age[1] * muscle[1] * weight[1]);
  }

  // macrodetails/height/<gender>-<age>-<muscle>-<weight>-<height>.target
  for (const combo of product(combinationsFor(f, ['gender', 'age', 'muscle', 'weight', 'height']))) {
    const [gender, age, muscle, weight, height] = combo;
    add(`macrodetails/height/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${height[0]}.target`, [gender[0], age[0], muscle[0], weight[0], height[0]], gender[1] * age[1] * muscle[1] * weight[1] * height[1]);
  }

  // macrodetails/proportions/<gender>-<age>-<muscle>-<weight>-<proportion>.target
  for (const combo of product(combinationsFor(f, ['gender', 'age', 'muscle', 'weight', 'bodyproportions']))) {
    const [gender, age, muscle, weight, proportion] = combo;
    add(`macrodetails/proportions/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${proportion[0]}.target`, [gender[0], age[0], muscle[0], weight[0], proportion[0]], gender[1] * age[1] * muscle[1] * weight[1] * proportion[1]);
  }

  // breast/<gender>-<age>-<muscle>-<weight>-<cup>-<firmness>.target
  // Male breast targets do not exist and have zero weight by construction.
  for (const combo of product(combinationsFor(f, ['gender', 'age', 'muscle', 'weight', 'breastsize', 'breastfirmness']))) {
    const [gender, age, muscle, weight, cup, firmness] = combo;
    if (gender[0] !== 'female') continue;
    add(`breast/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${cup[0]}-${firmness[0]}.target`, [gender[0], age[0], muscle[0], weight[0], cup[0], firmness[0]], gender[1] * age[1] * muscle[1] * weight[1] * cup[1] * firmness[1]);
  }

  return { targets: out, skipped };
}

/** Backwards-compatible array form for small pipeline scripts and tests. */
export function resolveMacroTargets(macro, targetsDir) {
  return resolveMacroTargetAudit(macro, targetsDir).targets;
}

export function resolveMacroTargetList(macro, targetsDir) {
  return resolveMacroTargets(macro, targetsDir);
}
