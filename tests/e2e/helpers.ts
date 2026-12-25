import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const FIXTURES = path.resolve(process.cwd(), 'tests', 'fixtures');

export function fixture(name: string): string {
  return path.join(FIXTURES, name);
}

export function fixtureMetadata(): Record<string, Record<string, unknown>> {
  return JSON.parse(readFileSync(path.join(FIXTURES, 'fixtures.json'), 'utf8'));
}

export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

export async function importViaInput(page: Page, files: string[]): Promise<void> {
  await page.locator('[data-testid=file-input]').setInputFiles(files);
}

export async function waitForCardCount(page: Page, count: number): Promise<void> {
  await expect(page.locator('.thumb-card')).toHaveCount(count, { timeout: 30_000 });
}

export async function waitForCurrentDetection(page: Page, timeout = 60_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const card = document.querySelector<HTMLElement>('.thumb-card[data-current="true"]');
      return (
        card !== null &&
        card.getAttribute('data-detection') !== 'running' &&
        card.getAttribute('data-detection') !== 'idle'
      );
    },
    undefined,
    { timeout },
  );
}

export async function waitForAllDetections(page: Page, count: number, timeout = 120_000): Promise<void> {
  await waitForCardCount(page, count);
  await page.waitForFunction(
    (expected) => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>('.thumb-card'));
      return (
        cards.length === expected &&
        cards.every((card) => {
          const state = card.getAttribute('data-detection');
          return state !== 'running' && state !== 'idle';
        })
      );
    },
    count,
    { timeout },
  );
}

export async function selectThumb(page: Page, index: number): Promise<void> {
  const name = await page.locator('.thumb-name').nth(index).innerText();
  await page.locator('.thumb-select').nth(index).click();
  await expect(page.locator('.thumb-card').nth(index)).toHaveAttribute('data-current', 'true');
  await expect(page.locator('.editor-title')).toHaveText(name);
  // EditorPanel is keyed by image so its ResizeObserver can re-fit the new
  // image. Wait for that first measurement/render before drawing or reading
  // the overlay canvas.
  await expect(page.locator('.image-stage')).toBeVisible();
}

export async function chooseTool(page: Page, label: '框选' | '画笔' | '移动'): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
}

export async function drawRectOnImage(
  page: Page,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  imageWidth: number,
  imageHeight: number,
): Promise<void> {
  const stage = await page.locator('.image-stage').boundingBox();
  if (!stage) throw new Error('Image stage is not visible');
  await page.mouse.move(
    stage.x + (x1 / imageWidth) * stage.width,
    stage.y + (y1 / imageHeight) * stage.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    stage.x + (x2 / imageWidth) * stage.width,
    stage.y + (y2 / imageHeight) * stage.height,
    { steps: 8 },
  );
  await page.mouse.up();
}

export async function drawStrokeOnImage(
  page: Page,
  from: [number, number],
  to: [number, number],
  imageWidth: number,
  imageHeight: number,
): Promise<void> {
  const stage = await page.locator('.image-stage').boundingBox();
  if (!stage) throw new Error('Image stage is not visible');
  await page.mouse.move(
    stage.x + (from[0] / imageWidth) * stage.width,
    stage.y + (from[1] / imageHeight) * stage.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    stage.x + (to[0] / imageWidth) * stage.width,
    stage.y + (to[1] / imageHeight) * stage.height,
    { steps: 6 },
  );
  await page.mouse.up();
}

export async function setRangeValue(page: Page, selector: string, value: string): Promise<void> {
  await page.locator(selector).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

export interface NormalizedBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export async function getOverlayBounds(page: Page): Promise<NormalizedBounds> {
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector<HTMLCanvasElement>('.selection-overlay');
      if (!canvas) return false;
      const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
      if (!pixels) return false;
      for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index] !== 0) return true;
      }
      return false;
    },
    undefined,
    { timeout: 10_000 },
  );
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.selection-overlay');
    if (!canvas) throw new Error('Selection overlay is missing');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = canvas.width;
    let right = -1;
    let top = canvas.height;
    let bottom = -1;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (pixels[(y * canvas.width + x) * 4 + 3] !== 0) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    if (right < left) throw new Error('Overlay is empty');
    return {
      x0: left / canvas.width,
      y0: top / canvas.height,
      x1: (right + 1) / canvas.width,
      y1: (bottom + 1) / canvas.height,
    };
  });
}

export interface PixelComparison {
  width: number;
  height: number;
  changedOutside: number;
  changedInside: number;
  changedTotal: number;
  sumAbsInside: number;
  hash: string;
}

/**
 * Fetches the in-memory original/result blobs (not network requests) and
 * compares their decoded pixels. Bounds are normalised to the original image.
 */
export async function compareResultToOriginal(
  page: Page,
  bounds: NormalizedBounds,
): Promise<PixelComparison> {
  return page.evaluate(async (safeBounds) => {
    const originalImage = document.querySelector<HTMLImageElement>('.stage-image:not(.stage-result)');
    const resultImage = document.querySelector<HTMLImageElement>('.stage-result');
    if (!originalImage || !resultImage) throw new Error('Comparison images are missing');
    const [originalBlob, resultBlob] = await Promise.all([
      fetch(originalImage.src).then((response) => response.blob()),
      fetch(resultImage.src).then((response) => response.blob()),
    ]);
    const [originalBitmap, resultBitmap] = await Promise.all([
      createImageBitmap(originalBlob),
      createImageBitmap(resultBlob),
    ]);
    if (originalBitmap.width !== resultBitmap.width || originalBitmap.height !== resultBitmap.height) {
      throw new Error('Result dimensions differ from original');
    }
    const width = originalBitmap.width;
    const height = originalBitmap.height;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No 2D context');
    context.drawImage(originalBitmap, 0, 0);
    const original = context.getImageData(0, 0, width, height).data;
    context.clearRect(0, 0, width, height);
    context.drawImage(resultBitmap, 0, 0);
    const result = context.getImageData(0, 0, width, height).data;
    originalBitmap.close();
    resultBitmap.close();

    // A two-pixel guard band accounts for anti-aliased overlay edges while
    // still catching any change that escaped the selected area.
    const x0 = Math.max(0, Math.floor(safeBounds.x0 * width) - 2);
    const y0 = Math.max(0, Math.floor(safeBounds.y0 * height) - 2);
    const x1 = Math.min(width, Math.ceil(safeBounds.x1 * width) + 2);
    const y1 = Math.min(height, Math.ceil(safeBounds.y1 * height) + 2);
    let changedInside = 0;
    let doneOutside = 0;
    let changedTotal = 0;
    let sumAbsInside = 0;
    let hash = 2166136261;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        let changed = false;
        let absolute = 0;
        for (let channel = 0; channel < 4; channel += 1) {
          const difference = result[offset + channel] - original[offset + channel];
          if (difference !== 0) changed = true;
          absolute += Math.abs(difference);
          hash = Math.imul(hash ^ result[offset + channel], 16777619) >>> 0;
        }
        if (changed) {
          changedTotal += 1;
          if (x >= x0 && x < x1 && y >= y0 && y < y1) {
            changedInside += 1;
            sumAbsInside += absolute;
          } else {
            doneOutside += 1;
          }
        }
      }
    }
    return {
      width,
      height,
      changedOutside: doneOutside,
      changedInside,
      changedTotal,
      sumAbsInside,
      hash: hash.toString(16),
    };
  }, bounds);
}

export function parseSeconds(facts: string): number {
  const match = facts.match(/用时\s*([\d.]+)\s*秒/);
  return match ? Number(match[1]) : 0;
}
