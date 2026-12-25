import { clamp, maskBounds } from './selections';
import type { RepairOutcome } from './repairTypes';
import type { InferenceSession } from 'onnxruntime-web/wasm';
import { inpaintFast } from './fastInpaint';

const INPUT_SIZE = 512;
const CONTEXT_PADDING = 32;

export interface Tile {
  x: number;
  y: number;
  size: number;
}

/**
 * Expands the watermark bounding box into a square tile with surrounding
 * context. MI-GAN's shipped ONNX export is fixed at 512×512, so the tile is
 * resized for inference and mapped back afterwards.
 */
export function miganTile(
  bounds: { x: number; y: number; width: number; height: number },
  imageWidth: number,
  imageHeight: number,
): Tile {
  const minSide = Math.max(bounds.width, bounds.height, Math.min(imageWidth, imageHeight));
  let size = Math.min(minSide, Math.max(bounds.width, bounds.height) + CONTEXT_PADDING * 2);
  size = Math.max(8, Math.floor(size));
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const x = clamp(Math.round(centerX - size / 2), 0, Math.max(0, imageWidth - size));
  const y = clamp(Math.round(centerY - size / 2), 0, Math.max(0, imageHeight - size));
  return { x, y, size };
}

function sampleRgba(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  channel: number,
): number {
  const sx = clamp(x, 0, width - 1);
  const sy = clamp(y, 0, height - 1);
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;
  const a = source[(y0 * width + x0) * 4 + channel] * (1 - fx) + source[(y0 * width + x1) * 4 + channel] * fx;
  const b = source[(y1 * width + x0) * 4 + channel] * (1 - fx) + source[(y1 * width + x1) * 4 + channel] * fx;
  return a * (1 - fy) + b * fy;
}

/** Builds the exact uint8 tensors expected by andraniksargsyan/migan. */
export function buildMiganInputs(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  tile: Tile,
): { image: Uint8Array; mask: Uint8Array } {
  const plane = INPUT_SIZE * INPUT_SIZE;
  const image = new Uint8Array(plane * 3);
  const maskTensor = new Uint8Array(plane);
  const scale = tile.size / INPUT_SIZE;
  for (let y = 0; y < INPUT_SIZE; y += 1) {
    const sourceY = tile.y + (y + 0.5) * scale - 0.5;
    const maskY = Math.min(height - 1, Math.max(0, Math.floor(tile.y + (y + 0.5) * scale)));
    for (let x = 0; x < INPUT_SIZE; x += 1) {
      const sourceX = tile.x + (x + 0.5) * scale - 0.5;
      const maskX = Math.min(width - 1, Math.max(0, Math.floor(tile.x + (x + 0.5) * scale)));
      const index = y * INPUT_SIZE + x;
      for (let channel = 0; channel < 3; channel += 1) {
        image[channel * plane + index] = Math.round(
          sampleRgba(source, width, height, sourceX, sourceY, channel),
        );
      }
      // The shipped export uses 255 for context/keep and 0 for the hole.
      maskTensor[index] = mask[maskY * width + maskX] !== 0 ? 0 : 255;
    }
  }
  return { image, mask: maskTensor };
}

function outputValue(
  data: Uint8Array | Float32Array,
  type: string,
  index: number,
): number {
  if (type === 'uint8' || data instanceof Uint8Array) {
    return data[index];
  }
  const value = data[index];
  // Defensive support for float exports; the pinned model is uint8.
  return value < 0 ? (value + 1) * 127.5 : value <= 1 ? value * 255 : value;
}

/**
 * Runs the pinned MI-GAN model on one local tile and composites only pixels
 * inside the user's mask. Pixels outside are copied from the source and are
 * never fed back from the generated tile.
 */
export async function inpaintMigan(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  session: InferenceSession,
  ort: typeof import('onnxruntime-web/wasm'),
  onProgress?: (progress: number, stage: string) => void,
  weights?: Uint8Array,
): Promise<RepairOutcome> {
  const bounds = maskBounds(mask, width, height);
  if (!bounds) {
    return { data: new Uint8ClampedArray(source), changedInside: 0, changedOutside: 0 };
  }
  const tile = miganTile(bounds, width, height);
  onProgress?.(0.16, '正在准备局部纹理');
  const inputs = buildMiganInputs(source, width, height, mask, tile);
  const feeds = {
    image: new ort.Tensor('uint8', inputs.image, [1, 3, INPUT_SIZE, INPUT_SIZE]),
    mask: new ort.Tensor('uint8', inputs.mask, [1, 1, INPUT_SIZE, INPUT_SIZE]),
  };
  onProgress?.(0.28, '正在本机重建选区');
  const result = await session.run(feeds);
  const output = result[session.outputNames[0]];
  if (!output) throw new Error('模型没有返回图像结果');
  onProgress?.(0.9, '正在合并修复结果');
  const outputData = output.data as Uint8Array | Float32Array;
  const outputSize = output.dims[output.dims.length - 1];
  const plane = outputSize * outputSize;
  const out = new Uint8ClampedArray(source);
  let changedInside = 0;
  const outputStep = outputSize / tile.size;

  const sourceX0 = Math.max(0, tile.x);
  const sourceY0 = Math.max(0, tile.y);
  const sourceX1 = Math.min(width, tile.x + tile.size);
  const sourceY1 = Math.min(height, tile.y + tile.size);

  for (let y = sourceY0; y < sourceY1; y += 1) {
    const ty = clamp((y - tile.y + 0.5) * outputStep - 0.5, 0, outputSize - 1);
    const oy0 = Math.floor(ty);
    const oy1 = Math.min(outputSize - 1, oy0 + 1);
    const fy = ty - oy0;
    for (let x = sourceX0; x < sourceX1; x += 1) {
      const maskIndex = y * width + x;
      if (mask[maskIndex] === 0) continue;
      const tx = clamp((x - tile.x + 0.5) * outputStep - 0.5, 0, outputSize - 1);
      const ox0 = Math.floor(tx);
      const ox1 = Math.min(outputSize - 1, ox0 + 1);
      const fx = tx - ox0;
      const p00 = oy0 * outputSize + ox0;
      const p10 = oy0 * outputSize + ox1;
      const p01 = oy1 * outputSize + ox0;
      const p11 = oy1 * outputSize + ox1;
      const sourceOffset = maskIndex * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const top =
          outputValue(outputData, output.type, channel * plane + p00) * (1 - fx) +
          outputValue(outputData, output.type, channel * plane + p10) * fx;
        const bottom =
          outputValue(outputData, output.type, channel * plane + p01) * (1 - fx) +
          outputValue(outputData, output.type, channel * plane + p11) * fx;
        const prediction = top * (1 - fy) + bottom * fy;
        const original = source[sourceOffset + channel];
        const blend = weights ? weights[maskIndex] / 255 : 1;
        const value = clamp(Math.round(original + blend * (prediction - original)), 0, 255);
        if (out[sourceOffset + channel] !== value) changedInside += 1;
        out[sourceOffset + channel] = value;
      }
    }
  }

  // MI-GAN predicts RGB only. Alpha is reconstructed with the same local
  // harmonic field used by fast mode, so transparent PNG watermarks do not
  // leave their old semi-opaque silhouette behind. For opaque JPG/PNG input
  // every alpha value is 255 and this pass is a no-op.
  const alphaFill = source.some((value, i) => i % 4 === 3 && value !== 255)
    ? inpaintFast(source, width, height, mask)
    : undefined;
  for (let i = 0; alphaFill && i < mask.length; i += 1) {
    if (mask[i] === 0) continue;
    const offset = i * 4 + 3;
    if (out[offset] !== alphaFill.data[offset]) {
      changedInside += 1;
      out[offset] = alphaFill.data[offset];
    }
  }

  onProgress?.(0.98, '正在检查修复边界');
  return {
    data: out,
    changedInside,
    changedOutside: 0,
  };
}
