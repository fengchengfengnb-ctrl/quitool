import type { RectSelection, SelectionShape } from '../types';
import { rasterizeSelections } from './selections';

// A detector box is only a search area. Look for a consistent light or
// dark stroke with background on opposite sides, so a single step edge
// (e.g. a kerb) is unlikely to qualify.
function traceBox(source: Uint8ClampedArray, stride: number, rect: RectSelection) {
  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const width = Math.min(stride, Math.ceil(rect.x + rect.width)) - left;
  const height = Math.min(source.length / 4 / stride, Math.ceil(rect.y + rect.height)) - top;
  const area = width * height;
  if (width < 24 || height < 10 || area > 2_000_000) return;
  const light = new Float32Array(area);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = ((top + y) * stride + left + x) * 4;
      if (source[i + 3] !== 255) return;
      light[y * width + x] = (source[i] + 2 * source[i + 1] + source[i + 2]) / 4;
    }
  }

  // Suppress grain before estimating the ink colour. Raw stone or film
  // grain otherwise produces stronger edges than the translucent lettering.
  const smooth = light.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      let sum = 0;
      for (const row of [i - width, i, i + width]) {
        sum += light[row - 1] + light[row] + light[row + 1];
      }
      smooth[i] = sum / 9;
    }
  }
  const radius = Math.max(3, Math.min(14, Math.round(height / 9)));
  const score = new Float32Array(area);
  let positive = 0;
  let negative = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const center = smooth[i];
      const dx = Math.min(radius, x - 1, width - x - 2);
      const dy = Math.min(radius, y - 1, height - y - 2) * width;
      for (const offset of [dx, dy, dx + dy, dy - dx]) {
        const a = center - smooth[i - offset];
        const b = center - smooth[i + offset];
        if (a * b <= 0) continue;
        const contrast = Math.sign(a) * Math.min(Math.abs(a), Math.abs(b));
        if (Math.abs(contrast) > Math.abs(score[i])) score[i] = contrast;
      }
      if (score[i] > 0) positive += score[i] ** 2;
      else negative += score[i] ** 2;
    }
  }

  // Compare the centres of letters with the background along the box rim.
  // A repeated bright/dark tail is useful when the texture has both polarities.
  const rim: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (Math.min(x, y, width - 1 - x, height - 1 - y) <= 3) rim.push(smooth[y * width + x]);
    }
  }
  rim.sort((a, b) => a - b);
  const low = rim[Math.floor(rim.length * 0.01)] - 4;
  const high = rim[Math.floor(rim.length * 0.99)] + 4;
  let pale = 0;
  let dark = 0;
  for (let i = 0; i < area; i++) {
    if (smooth[i] > high && score[i] > 8) pale++;
    if (smooth[i] < low && score[i] < -8) dark++;
  }
  const distinctInk = Math.max(pale, dark) > area * 0.028 &&
    Math.max(pale, dark) > 2 * Math.min(pale, dark);
  const polarity = Math.sign(distinctInk ? pale - dark : positive - negative);
  const noise = Math.sqrt(Math.min(positive, negative) / area);
  const threshold = Math.max(13, noise * 2.2);
  const pad = Math.max(2, Math.round(radius * 0.55));
  const weights = new Uint8Array(area);
  let seeds = 0;
  for (let i = 0; i < area; i++) {
    const ink = polarity > 0 ? smooth[i] > high : smooth[i] < low;
    if (distinctInk && !ink) continue;
    if (score[i] * polarity < (distinctInk ? 8 : threshold)) continue;
    seeds++;
    const x = i % width;
    const y = Math.floor(i / width);
    for (let row = Math.max(0, y - pad); row <= Math.min(height - 1, y + pad); row++) {
      for (let col = Math.max(0, x - pad); col <= Math.min(width - 1, x + pad); col++) {
        const distance = Math.hypot(col - x, row - y);
        const weight = Math.round(255 * Math.min(1, pad + 0.5 - distance));
        const index = row * width + col;
        if (weight > weights[index]) weights[index] = weight;
      }
    }
  }
  // Ambiguous polarity or very sparse responses can leave whole letters behind.
  if (seeds < area * 0.025 || (!distinctInk && Math.max(positive, negative) < 1.3 * Math.min(positive, negative))) return;
  return { left, top, width, height, weights };
}

export function refineAutoMask(
  source: Uint8ClampedArray, width: number, height: number,
  shapes: SelectionShape[], mask: Uint8Array,
) {
  const automatic = shapes.filter((s): s is RectSelection => s.type === 'rect' && s.origin === 'auto');
  if (!automatic.length) return;
  const full = shapes.filter(s => s.origin === 'manual' || s.type === 'stroke');
  const traced = [];
  for (const rect of automatic) {
    const box = traceBox(source, width, rect);
    if (box) traced.push(box);
    else full.push(rect);
  }
  if (!traced.length) return;
  const weights = rasterizeSelections(full, width, height);
  for (let i = 0; i < weights.length; i++) weights[i] *= 255;
  for (const box of traced) {
    for (let y = 0; y < box.height; y++) {
      for (let x = 0; x < box.width; x++) {
        const i = (box.top + y) * width + box.left + x;
        weights[i] = Math.max(weights[i], box.weights[y * box.width + x]);
      }
    }
  }
  for (let i = 0; i < mask.length; i++) {
    if (!weights[i]) mask[i] = 0;
  }
  return weights;
}
