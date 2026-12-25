import { describe, expect, it } from 'vitest';
import { inpaintFast } from '../src/lib/fastInpaint';
import { miganTile, buildMiganInputs } from '../src/lib/miganInpaint';

function makeLinearImage(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / (width - 1)) * 190 + 20);
      data[i + 1] = Math.round((y / (height - 1)) * 150 + 30);
      data[i + 2] = Math.round(90 + (x / (width - 1)) * 100);
      data[i + 3] = 255;
    }
  }
  return data;
}

describe('fast local inpaint', () => {
  it('preserves every pixel outside the mask and restores a smooth gradient', () => {
    const width = 96;
    const height = 72;
    const source = makeLinearImage(width, height);
    const mask = new Uint8Array(width * height);
    for (let y = 28; y < 42; y += 1) {
      for (let x = 34; x < 62; x += 1) mask[y * width + x] = 1;
    }
    // Paint a bright faux watermark into the hole before repairing.
    const corrupted = new Uint8ClampedArray(source);
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i]) {
        corrupted[i * 4] = 255;
        corrupted[i * 4 + 1] = 250;
        corrupted[i * 4 + 2] = 240;
      }
    }
    const result = inpaintFast(corrupted, width, height, mask);
    expect(result.changedOutside).toBe(0);
    expect(result.changedInside).toBeGreaterThan(0);
    for (let i = 0; i < mask.length; i += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        if (!mask[i]) {
          expect(result.data[i * 4 + channel]).toBe(corrupted[i * 4 + channel]);
        }
      }
    }
    let totalError = 0;
    let samples = 0;
    for (let y = 31; y < 39; y += 1) {
      for (let x = 37; x < 59; x += 1) {
        const p = (y * width + x) * 4;
        totalError += Math.abs(result.data[p] - source[p]);
        totalError += Math.abs(result.data[p + 1] - source[p + 1]);
        totalError += Math.abs(result.data[p + 2] - source[p + 2]);
        samples += 3;
      }
    }
    expect(totalError / samples).toBeLessThan(5);
  });

  it('returns an exact copy when the mask is empty', () => {
    const width = 20;
    const height = 12;
    const source = makeLinearImage(width, height);
    const result = inpaintFast(source, width, height, new Uint8Array(width * height));
    expect(result.changedInside).toBe(0);
    expect(result.changedOutside).toBe(0);
    expect(Array.from(result.data)).toEqual(Array.from(source));
  });

  it('removes the opacity of a watermark on a transparent background', () => {
    const width = 60;
    const height = 40;
    const source = new Uint8ClampedArray(width * height * 4);
    // Opaque content on the left, transparent background elsewhere.
    for (let y = 8; y < 28; y += 1) {
      for (let x = 8; x < 22; x += 1) {
        const i = (y * width + x) * 4;
        source[i] = 40;
        source[i + 1] = 120;
        source[i + 2] = 210;
        source[i + 3] = 255;
      }
    }
    // Semi-transparent white watermark far from the opaque content.
    const mask = new Uint8Array(width * height);
    for (let y = 26; y < 34; y += 1) {
      for (let x = 38; x < 54; x += 1) {
        const i = (y * width + x) * 4;
        source[i] = 255;
        source[i + 1] = 255;
        source[i + 2] = 255;
        source[i + 3] = 180;
        mask[y * width + x] = 1;
      }
    }
    const result = inpaintFast(source, width, height, mask);
    expect(result.changedOutside).toBe(0);
    let alphaSum = 0;
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i]) alphaSum += result.data[i * 4 + 3];
    }
    // Surrounding alpha is zero, so the reconstructed hole fades back to zero.
    expect(alphaSum / (mask.length === 0 ? 1 : 128)).toBeLessThan(10);
    // Opaque content elsewhere is bit-identical.
    expect(result.data[(12 * width + 10) * 4 + 3]).toBe(255);
  });
});

describe('fine model preprocessing', () => {
  it('creates a square context tile around the selection', () => {
    const tile = miganTile({ x: 100, y: 50, width: 80, height: 20 }, 320, 240);
    expect(tile.x).toBeLessThanOrEqual(100);
    expect(tile.y).toBeLessThanOrEqual(50);
    expect(tile.x + tile.size).toBeGreaterThanOrEqual(180);
    expect(tile.y + tile.size).toBeGreaterThanOrEqual(70);
    expect(tile.x).toBeGreaterThanOrEqual(0);
    expect(tile.y).toBeGreaterThanOrEqual(0);
    expect(tile.x + tile.size).toBeLessThanOrEqual(320);
    expect(tile.y + tile.size).toBeLessThanOrEqual(240);
  });

  it('uses 255=keep / 0=hole uint8 mask polarity and 512×512 planar tensors', () => {
    const width = 180;
    const height = 120;
    const source = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < source.length; i += 4) {
      source[i] = 12;
      source[i + 1] = 90;
      source[i + 2] = 180;
      source[i + 3] = 255;
    }
    const mask = new Uint8Array(width * height);
    for (let y = 40; y < 70; y += 1) {
      for (let x = 70; x < 110; x += 1) mask[y * width + x] = 1;
    }
    const tile = miganTile({ x: 70, y: 40, width: 40, height: 30 }, width, height);
    const inputs = buildMiganInputs(source, width, height, mask, tile);
    expect(inputs.image.length).toBe(3 * 512 * 512);
    expect(inputs.mask.length).toBe(512 * 512);
    // Find the tile pixel corresponding to the middle of the hole.
    const px = Math.floor(((90 - tile.x) / tile.size) * 512);
    const py = Math.floor(((55 - tile.y) / tile.size) * 512);
    expect(inputs.mask[py * 512 + px]).toBe(0);
    expect(inputs.mask[0]).toBe(255);
    expect(inputs.image[py * 512 + px]).toBe(12);
    expect(inputs.image[512 * 512 + py * 512 + px]).toBe(90);
    expect(inputs.image[2 * 512 * 512 + py * 512 + px]).toBe(180);
  });
});

describe('fine automatic stroke selection', () => {
  it('preserves gaps on textured stone and respects manual corrections', async () => {
    const { readFileSync } = await import('node:fs');
    const { decode } = await import('jpeg-js');
    const { refineAutoMask } = await import('../src/lib/strokeMask');
    const { createRect, rasterizeSelections } = await import('../src/lib/selections');
    const { data, width, height } = decode(readFileSync('tests/fixtures/pavement-watermark-light.jpg'));
    const shapes = [createRect(993, 897, 275, 48, 'auto'), createRect(995, 899, 4, 4)];
    const mask = rasterizeSelections(shapes, width, height);
    const weights = refineAutoMask(new Uint8ClampedArray(data), width, height, shapes, mask);
    expect(weights?.[900 * width + 996]).toBe(255);
    expect(mask[896 * width + 1000]).toBe(0);
    const area = mask.reduce((sum, value) => sum + value, 0);
    expect(area).toBeGreaterThan(1000);
    expect(area).toBeLessThan(275 * 48 * 0.7);
  });
});
