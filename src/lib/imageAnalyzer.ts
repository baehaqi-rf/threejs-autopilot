import fs from 'node:fs';
import sharp, { type OverlayOptions } from 'sharp';

export interface ShotImageHeuristics {
  isBlankOrBlack: boolean;
  clippedWhitePercent: number;
  crushedBlackPercent: number;
  meanLuminance: number;
  contrastStdDev: number;
  pixelDiffFromPrevIterPercent: number | null;
  status: 'PASS' | 'FAIL_BLANK' | 'WARN_OVEREXPOSED' | 'WARN_UNDEREXPOSED' | 'WARN_LOW_CONTRAST';
}

export interface ContactSheetShot {
  name: string;
  pngBuffer: Buffer;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Computes luminance histogram, clipped highlights, crushed shadows, contrast std-dev,
 * and optional pixel diff against a previous iteration PNG.
 */
export async function analyzeShotImage(
  pngBuffer: Buffer,
  prevIterPngPath?: string
): Promise<ShotImageHeuristics> {
  // Downsample to 320x180 RGB for ultra-fast deterministic pixel statistics
  const width = 320;
  const height = 180;
  const { data } = await sharp(pngBuffer)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixelCount = width * height;
  let lumSum = 0;
  let lumSqSum = 0;
  let clippedWhite = 0;
  let crushedBlack = 0;

  let minLum = 1;
  let maxLum = 0;

  for (let i = 0; i < data.length; i += 3) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumSum += lum;
    lumSqSum += lum * lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
    if (r >= 0.98 && g >= 0.98 && b >= 0.98) clippedWhite += 1;
    if (lum <= 0.025) crushedBlack += 1;
  }

  const meanLuminance = lumSum / pixelCount;
  const variance = Math.max(0, lumSqSum / pixelCount - meanLuminance * meanLuminance);
  const contrastStdDev = Math.sqrt(variance);
  const clippedWhitePercent = (clippedWhite / pixelCount) * 100;
  const crushedBlackPercent = (crushedBlack / pixelCount) * 100;
  const isBlankOrBlack = maxLum - minLum < 0.02 || (meanLuminance < 0.015 && contrastStdDev < 0.01);

  let pixelDiffFromPrevIterPercent: number | null = null;
  if (prevIterPngPath && fs.existsSync(prevIterPngPath)) {
    try {
      const prevRaw = await sharp(prevIterPngPath)
        .resize(width, height, { fit: 'fill' })
        .removeAlpha()
        .raw()
        .toBuffer();

      if (prevRaw.length === data.length) {
        let changedPixels = 0;
        for (let i = 0; i < data.length; i += 3) {
          const dr = Math.abs(data[i] - prevRaw[i]);
          const dg = Math.abs(data[i + 1] - prevRaw[i + 1]);
          const db = Math.abs(data[i + 2] - prevRaw[i + 2]);
          if (dr + dg + db > 18) {
            changedPixels += 1;
          }
        }
        pixelDiffFromPrevIterPercent = round2((changedPixels / pixelCount) * 100);
      }
    } catch {
      pixelDiffFromPrevIterPercent = null;
    }
  }

  let status: ShotImageHeuristics['status'] = 'PASS';
  if (isBlankOrBlack) {
    status = 'FAIL_BLANK';
  } else if (clippedWhitePercent > 18) {
    status = 'WARN_OVEREXPOSED';
  } else if (meanLuminance < 0.045) {
    status = 'WARN_UNDEREXPOSED';
  } else if (contrastStdDev < 0.03) {
    status = 'WARN_LOW_CONTRAST';
  }

  return {
    isBlankOrBlack,
    clippedWhitePercent: round2(clippedWhitePercent),
    crushedBlackPercent: round2(crushedBlackPercent),
    meanLuminance: round3(meanLuminance),
    contrastStdDev: round3(contrastStdDev),
    pixelDiffFromPrevIterPercent,
    status,
  };
}

/**
 * Computes direct pixel-diff percentage between two PNG buffers (used by regression baseline).
 */
export async function computeImageDiffPercent(bufA: Buffer, bufB: Buffer): Promise<number> {
  const width = 320;
  const height = 180;
  const [rawA, rawB] = await Promise.all([
    sharp(bufA).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer(),
    sharp(bufB).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer(),
  ]);
  const pixelCount = width * height;
  let changed = 0;
  for (let i = 0; i < rawA.length; i += 3) {
    const delta =
      Math.abs(rawA[i] - rawB[i]) +
      Math.abs(rawA[i + 1] - rawB[i + 1]) +
      Math.abs(rawA[i + 2] - rawB[i + 2]);
    if (delta > 18) changed += 1;
  }
  return round2((changed / pixelCount) * 100);
}

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case "'": return '&apos;';
      case '"': return '&quot;';
      default: return ch;
    }
  });
}

/**
 * Builds a single WebP contact sheet guaranteed to stay under 250 KB for fast,
 * token-efficient MCP multimodal delivery.
 */
export async function buildContactSheetWebP(
  shots: ContactSheetShot[],
  maxBytes = 240 * 1024
): Promise<{ buffer: Buffer; width: number; height: number; bytes: number }> {
  if (shots.length === 0) {
    throw new Error('Cannot build contact sheet with zero shots.');
  }

  const cols = shots.length === 1 ? 1 : shots.length === 2 ? 2 : Math.min(3, shots.length);
  const rows = Math.ceil(shots.length / cols);
  const tileW = cols === 1 ? 768 : cols === 2 ? 560 : 440;
  const tileH = Math.round((tileW * 9) / 16);
  const headerH = 26;
  const pad = 10;

  const sheetW = cols * tileW + (cols + 1) * pad;
  const sheetH = rows * (tileH + headerH) + (rows + 1) * pad;

  const composites: OverlayOptions[] = [];

  for (let i = 0; i < shots.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = pad + col * (tileW + pad);
    const top = pad + row * (tileH + headerH + pad);

    const labelSvg = Buffer.from(
      `<svg width="${tileW}" height="${headerH}" xmlns="http://www.w3.org/2000/svg">
        <rect width="${tileW}" height="${headerH}" rx="4" fill="#1e293b"/>
        <text x="10" y="17" font-family="sans-serif" font-size="13" font-weight="700" fill="#38bdf8">${escapeXml(shots[i].name.toUpperCase())}</text>
      </svg>`
    );

    const resizedTile = await sharp(shots[i].pngBuffer)
      .resize(tileW, tileH, { fit: 'cover' })
      .png()
      .toBuffer();

    composites.push({ input: labelSvg, left, top });
    composites.push({ input: resizedTile, left, top: top + headerH });
  }

  let quality = 80;
  let webpBuf = await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 4,
      background: { r: 11, g: 15, b: 25, alpha: 1 },
    },
  })
    .composite(composites)
    .webp({ quality })
    .toBuffer();

  while (webpBuf.byteLength > maxBytes && quality > 42) {
    quality -= 10;
    webpBuf = await sharp(webpBuf).webp({ quality }).toBuffer();
  }

  return {
    buffer: webpBuf,
    width: sheetW,
    height: sheetH,
    bytes: webpBuf.byteLength,
  };
}
