import { maskBounds } from './selections';
import type { RepairOutcome } from './repairTypes';

interface PyramidLevel {
  width: number;
  height: number;
  /** Interleaved RGBA, 4 floats per pixel (alpha is reconstructed too). */
  rgb: Float32Array;
  /** 1 means the pixel is a hole and must be recomputed. */
  mask: Uint8Array;
}

function levelMaskBounds(level: PyramidLevel): ReturnType<typeof maskBounds> {
  return maskBounds(level.mask, level.width, level.height);
}

function buildBaseLevel(
  source: Uint8ClampedArray,
  width: number,
  mask: Uint8Array,
  roiX: number,
  roiY: number,
  roiWidth: number,
  roiHeight: number,
): PyramidLevel {
  const rgb = new Float32Array(roiWidth * roiHeight * 4);
  const roiMask = new Uint8Array(roiWidth * roiHeight);
  for (let y = 0; y < roiHeight; y += 1) {
    const srcRow = (roiY + y) * width + roiX;
    for (let x = 0; x < roiWidth; x += 1) {
      const src = srcRow + x;
      const dst = y * roiWidth + x;
      const p = dst * 4;
      rgb[p] = source[src * 4];
      rgb[p + 1] = source[src * 4 + 1];
      rgb[p + 2] = source[src * 4 + 2];
      rgb[p + 3] = source[src * 4 + 3];
      roiMask[dst] = mask[src];
    }
  }
  return { width: roiWidth, height: roiHeight, rgb, mask: roiMask };
}

function downsampleLevel(level: PyramidLevel): PyramidLevel {
  const width = Math.max(1, Math.floor(level.width / 2));
  const height = Math.max(1, Math.floor(level.height / 2));
  const rgb = new Float32Array(width * height * 4);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let knownCount = 0;
      for (let dy = 0; dy < 2; dy += 1) {
        const sy = y * 2 + dy;
        if (sy >= level.height) continue;
        for (let dx = 0; dx < 2; dx += 1) {
          const sx = x * 2 + dx;
          if (sx >= level.width) continue;
          const src = sy * level.width + sx;
          if (level.mask[src] !== 0) continue;
          const p = src * 4;
          r += level.rgb[p];
          g += level.rgb[p + 1];
          b += level.rgb[p + 2];
          a += level.rgb[p + 3];
          knownCount += 1;
        }
      }
      const dst = y * width + x;
      if (knownCount === 0) {
        mask[dst] = 1;
      } else {
        const p = dst * 4;
        rgb[p] = r / knownCount;
        rgb[p + 1] = g / knownCount;
        rgb[p + 2] = b / knownCount;
        rgb[p + 3] = a / knownCount;
      }
    }
  }
  return { width, height, rgb, mask };
}

function fillCoarsestWithDiffusion(level: PyramidLevel): void {
  const { width, height, rgb, mask } = level;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let count = 0;
  for (let i = 0; i < width * height; i += 1) {
    if (mask[i] !== 0) continue;
    r += rgb[i * 4];
    g += rgb[i * 4 + 1];
    b += rgb[i * 4 + 2];
    a += rgb[i * 4 + 3];
    count += 1;
  }
  if (count === 0) return;
  r /= count;
  g /= count;
  b /= count;
  a /= count;
  for (let i = 0; i < width * height; i += 1) {
    if (mask[i] === 0) continue;
    rgb[i * 4] = r;
    rgb[i * 4 + 1] = g;
    rgb[i * 4 + 2] = b;
    rgb[i * 4 + 3] = a;
  }

  const iterations = Math.min(260, Math.max(90, width + height));
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let maxChange = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (mask[index] === 0) continue;
        const left = x > 0 ? index - 1 : index;
        const right = x + 1 < width ? index + 1 : index;
        const up = y > 0 ? index - width : index;
        const down = y + 1 < height ? index + width : index;
        for (let channel = 0; channel < 4; channel += 1) {
          const offset = channel;
          const value =
            (rgb[left * 4 + offset] +
              rgb[right * 4 + offset] +
              rgb[up * 4 + offset] +
              rgb[down * 4 + offset]) /
            4;
          const change = Math.abs(value - rgb[index * 4 + offset]);
          if (change > maxChange) maxChange = change;
          rgb[index * 4 + offset] = value;
        }
      }
    }
    if (maxChange < 0.01) break;
  }
}

function sampleBilinear(level: PyramidLevel, x: number, y: number, channel: number): number {
  const cx = Math.max(0, Math.min(level.width - 1, (x - 0.5) / 2));
  const cy = Math.max(0, Math.min(level.height - 1, (y - 0.5) / 2));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(level.width - 1, x0 + 1);
  const y1 = Math.min(level.height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const p00 = (y0 * level.width + x0) * 4 + channel;
  const p10 = (y0 * level.width + x1) * 4 + channel;
  const p01 = (y1 * level.width + x0) * 4 + channel;
  const p11 = (y1 * level.width + x1) * 4 + channel;
  const top = level.rgb[p00] * (1 - fx) + level.rgb[p10] * fx;
  const bottom = level.rgb[p01] * (1 - fx) + level.rgb[p11] * fx;
  return top * (1 - fy) + bottom * fy;
}

function refineLevel(coarse: PyramidLevel, fine: PyramidLevel, passes: number): void {
  const { width, height, rgb, mask } = fine;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (mask[index] === 0) continue;
      for (let channel = 0; channel < 4; channel += 1) {
        rgb[index * 4 + channel] = sampleBilinear(coarse, x, y, channel);
      }
    }
  }

  for (let pass = 0; pass < passes; pass += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (mask[index] === 0) continue;
        const left = x > 0 ? index - 1 : index;
        const right = x + 1 < width ? index + 1 : index;
        const up = y > 0 ? index - width : index;
        const down = y + 1 < height ? index + width : index;
        for (let channel = 0; channel < 4; channel += 1) {
          rgb[index * 4 + channel] =
            (rgb[left * 4 + channel] +
              rgb[right * 4 + channel] +
              rgb[up * 4 + channel] +
              rgb[down * 4 + channel]) /
            4;
        }
      }
    }
  }
}

/**
 * Fast local repair: a coarse-to-fine harmonic diffusion constrained to the
 * selected pixels. It is deterministic, single threaded and very light on
 * mobile. Its output is intentionally smooth — ideal for walls and gradients,
 * not for reconstructing detailed repeating stone or brick patterns.
 */
export function inpaintFast(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
): RepairOutcome {
  const bounds = maskBounds(mask, width, height);
  if (!bounds) {
    return {
      data: new Uint8ClampedArray(source),
      changedInside: 0,
      changedOutside: 0,
    };
  }

  const padding = Math.min(64, Math.max(10, Math.ceil(Math.max(bounds.width, bounds.height) * 0.22)));
  const roiX = Math.max(0, bounds.x - padding);
  const roiY = Math.max(0, bounds.y - padding);
  const roiRight = Math.min(width, bounds.x + bounds.width + padding);
  const roiBottom = Math.min(height, bounds.y + bounds.height + padding);
  const roiWidth = Math.max(1, roiRight - roiX);
  const roiHeight = Math.max(1, roiBottom - roiY);

  const levels: PyramidLevel[] = [
    buildBaseLevel(source, width, mask, roiX, roiY, roiWidth, roiHeight),
  ];

  while (levels.length < 8) {
    const current = levels[levels.length - 1];
    const currentBounds = levelMaskBounds(current);
    if (!currentBounds) break;
    if (Math.max(currentBounds.width, currentBounds.height) <= 14) break;
    if (current.width < 28 || current.height < 28) break;
    const next = downsampleLevel(current);
    if (!levelMaskBounds(next)) break;
    levels.push(next);
  }

  fillCoarsestWithDiffusion(levels[levels.length - 1]);
  for (let i = levels.length - 2; i >= 0; i -= 1) {
    refineLevel(levels[i + 1], levels[i], i === 0 ? 12 : 8);
  }

  const output = new Uint8ClampedArray(source);
  const fine = levels[0];
  let changedInside = 0;
  for (let y = 0; y < fine.height; y += 1) {
    for (let x = 0; x < fine.width; x += 1) {
      const fineIndex = y * fine.width + x;
      if (fine.mask[fineIndex] === 0) continue;
      const target = (roiY + y) * width + (roiX + x);
      const targetOffset = target * 4;
      const rgbOffset = fineIndex * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const value = Math.max(0, Math.min(255, Math.round(fine.rgb[rgbOffset + channel])));
        if (output[targetOffset + channel] !== value) changedInside += 1;
        output[targetOffset + channel] = value;
      }
    }
  }

  return {
    data: output,
    changedInside,
    changedOutside: 0,
  };
}
