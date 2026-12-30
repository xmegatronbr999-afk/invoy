import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const imageDecoder = async (buf) => {
  const { data, info } = await sharp(Buffer.from(buf)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};

/** Encode a PNG as a mipmapped KTX2/Basis texture for the existing loader. */
export async function encodeKTX2(pngBuffer, opts = {}) {
  const perceptual = opts.isPerceptual ?? true;
  return encodeToKTX2(new Uint8Array(pngBuffer), {
    imageDecoder,
    isUASTC: opts.isUASTC ?? false,
    isNormalMap: opts.isNormalMap ?? false,
    isPerceptual: perceptual,
    isSetKTX2SRGBTransferFunc: perceptual,
    generateMipmap: true,
    qualityLevel: opts.qualityLevel ?? 210,
    compressionLevel: 4,
  });
}

/** Remove the right-edge MakeHuman watermark strip without changing UVs. */
export async function cleanSkinAtlas(srcPath, size = 1024) {
  const img = sharp(srcPath).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const bg = [data[0], data[1], data[2], 255];
  const stripStart = Math.floor(info.width * 0.978);
  const stripWidth = info.width - stripStart;
  const strip = Buffer.alloc(stripWidth * info.height * 4);
  for (let i = 0; i < strip.length; i += 4) {
    strip[i] = bg[0]; strip[i + 1] = bg[1]; strip[i + 2] = bg[2]; strip[i + 3] = 255;
  }
  const basePng = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png().toBuffer();
  const composited = await sharp(basePng)
    .composite([{ input: strip, raw: { width: stripWidth, height: info.height, channels: 4 }, left: stripStart, top: 0 }])
    .png().toBuffer();
  return sharp(composited).resize(size, size).png().toBuffer();
}

/**
 * Generate runtime KTX2 textures from the cached CC0 sources.
 *
 * The eye atlas is the native MakeHuman brown_eye.png. Its two iris/sclera
 * islands are used directly by the native eye OBJ UVs; no synthetic planar
 * eye texture is substituted.
 */
export async function buildTextures(skinsDir, outDir, options = {}) {
  mkdirSync(outDir, { recursive: true });
  const report = {};
  const jobs = [
    { name: 'skin_male.ktx2', src: 'young_caucasian_male_diffuse.png', kind: 'diffuse' },
    { name: 'skin_female.ktx2', src: 'young_caucasian_female_diffuse.png', kind: 'diffuse' },
    { name: 'normal_male.ktx2', src: 'Aksel_Skin_NRM.png', kind: 'normal' },
    { name: 'normal_female.ktx2', src: 'orkMeshNORMAL.png', kind: 'normal' },
    { name: 'eye_brown.ktx2', src: 'brown_eye.png', kind: 'eye' },
  ];

  for (const job of jobs) {
    const outputPath = join(outDir, job.name);
    if (options.reuse && existsSync(outputPath)) {
      report[job.name] = {
        source: job.src,
        bytes: statSync(outputPath).size,
        format: job.kind === 'diffuse' ? 'KTX2 ETC1S' : 'KTX2 UASTC',
        resolution: '1024x1024',
        colorSpace: job.kind === 'normal' ? 'linear' : 'sRGB',
        reused: true,
      };
      console.log(`  texture ${job.name}: reused`);
      continue;
    }
    const sourcePath = join(skinsDir, job.src);
    const png = job.kind === 'diffuse'
      ? await cleanSkinAtlas(sourcePath, 1024)
      : await sharp(sourcePath).resize(job.kind === 'normal' ? 1024 : 1024, job.kind === 'normal' ? 1024 : 1024).png().toBuffer();
    const ktx2 = await encodeKTX2(png, {
      isUASTC: job.kind !== 'diffuse',
      isNormalMap: job.kind === 'normal',
      isPerceptual: job.kind !== 'normal',
    });
    writeFileSync(outputPath, ktx2);
    report[job.name] = {
      source: job.src,
      bytes: ktx2.length,
      format: job.kind === 'diffuse' ? 'KTX2 ETC1S' : 'KTX2 UASTC',
      resolution: '1024x1024',
      colorSpace: job.kind === 'normal' ? 'linear' : 'sRGB',
    };
    console.log(`  texture ${job.name}: ${(ktx2.length / 1024).toFixed(1)} KB`);
  }
  return report;
}
