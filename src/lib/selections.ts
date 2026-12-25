import type {
  ImageItem,
  Point,
  RectSelection,
  SelectionShape,
  StrokeSelection,
} from '../types';
import { makeId } from './ids';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface MaskBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isRect(shape: SelectionShape): shape is RectSelection {
  return shape.type === 'rect';
}

export function isStroke(shape: SelectionShape): shape is StrokeSelection {
  return shape.type === 'stroke';
}

export function createRect(
  x: number,
  y: number,
  width: number,
  height: number,
  origin: 'manual' | 'auto' = 'manual',
): RectSelection {
  return {
    id: makeId('rect'),
    type: 'rect',
    x,
    y,
    width,
    height,
    origin,
  };
}

export function createStroke(
  points: Point[],
  radius: number,
  origin: 'manual' | 'auto' = 'manual',
): StrokeSelection {
  return {
    id: makeId('stroke'),
    type: 'stroke',
    points,
    radius,
    origin,
  };
}

export function hasSelection(item: Pick<ImageItem, 'selections'>): boolean {
  return item.selections.length > 0;
}

export function hasManualSelection(item: Pick<ImageItem, 'selections'>): boolean {
  return item.selections.some((shape) => shape.origin === 'manual');
}

function squareDistanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return (px - (ax + dx * t)) ** 2 + (py - (ay + dy * t)) ** 2;
}

/**
 * Rasterises all selections in original, orientation-corrected pixel coordinates.
 * A rectangle selects its whole area. A brush stroke selects every pixel touched
 * by its round nib along every segment.
 */
export function rasterizeSelections(
  shapes: SelectionShape[],
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const shape of shapes) {
    if (shape.type === 'rect') {
      const left = clamp(Math.floor(shape.x), 0, width);
      const top = clamp(Math.floor(shape.y), 0, height);
      const right = clamp(Math.ceil(shape.x + shape.width), 0, width);
      const bottom = clamp(Math.ceil(shape.y + shape.height), 0, height);
      for (let y = top; y < bottom; y += 1) {
        mask.fill(1, y * width + left, y * width + right);
      }
      continue;
    }

    const points = shape.points;
    if (points.length === 0) continue;
    const radius = Math.max(0.5, shape.radius);
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[Math.min(i + 1, points.length - 1)];
      if (i === points.length - 1 && points.length > 1) break;
      const left = clamp(Math.floor(Math.min(a.x, b.x) - radius), 0, width);
      const right = clamp(Math.ceil(Math.max(a.x, b.x) + radius), 0, width);
      const top = clamp(Math.floor(Math.min(a.y, b.y) - radius), 0, height);
      const bottom = clamp(Math.ceil(Math.max(a.y, b.y) + radius), 0, height);
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          if (squareDistanceToSegment(x + 0.5, y + 0.5, a.x, a.y, b.x, b.y) <= radius * radius) {
            mask[y * width + x] = 1;
          }
        }
      }
    }
    if (points.length === 1) {
      const c = points[0];
      const left = clamp(Math.floor(c.x - radius), 0, width);
      const right = clamp(Math.ceil(c.x + radius), 0, width);
      const top = clamp(Math.floor(c.y - radius), 0, height);
      const bottom = clamp(Math.ceil(c.y + radius), 0, height);
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          if ((x + 0.5 - c.x) ** 2 + (y + 0.5 - c.y) ** 2 <= radius * radius) {
            mask[y * width + x] = 1;
          }
        }
      }
    }
  }
  return mask;
}

export function maskBounds(mask: Uint8Array, width: number, height: number): MaskBounds | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (mask[row + x] !== 0) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < left) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

export function countMask(mask: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] !== 0) count += 1;
  }
  return count;
}

/**
 * Maps selections from one oriented image size to another by independent X/Y
 * ratios. This keeps the same relative corner placement across different sizes.
 */
export function mapSelections(
  shapes: SelectionShape[],
  fromWidth: number,
  fromHeight: number,
  toWidth: number,
  toHeight: number,
): SelectionShape[] {
  const sx = toWidth / fromWidth;
  const sy = toHeight / fromHeight;
  const scale = (sx + sy) / 2;

  return shapes.map((shape) => {
    if (shape.type === 'rect') {
      const left = clamp(shape.x * sx, 0, toWidth);
      const top = clamp(shape.y * sy, 0, toHeight);
      const right = clamp((shape.x + shape.width) * sx, 0, toWidth);
      const bottom = clamp((shape.y + shape.height) * sy, 0, toHeight);
      return {
        ...shape,
        id: makeId('rect'),
        origin: 'manual',
        x: left,
        y: top,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
      } satisfies RectSelection;
    }
    return {
      ...shape,
      id: makeId('stroke'),
      origin: 'manual',
      radius: Math.max(1, shape.radius * scale),
      points: shape.points.map((p) => ({
        x: clamp(p.x * sx, 0, toWidth),
        y: clamp(p.y * sy, 0, toHeight),
      })),
    } satisfies StrokeSelection;
  });
}

/**
 * Bounding boxes of selected pixels, in original image coordinates.
 * Used for debug output and for keeping brush overlays cheap.
 */
export function selectionBounds(shapes: SelectionShape[]): MaskBounds | null {
  if (shapes.length === 0) return null;
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const shape of shapes) {
    if (shape.type === 'rect') {
      left = Math.min(left, shape.x);
      top = Math.min(top, shape.y);
      right = Math.max(right, shape.x + shape.width);
      bottom = Math.max(bottom, shape.y + shape.height);
    } else {
      for (const p of shape.points) {
        left = Math.min(left, p.x - shape.radius);
        top = Math.min(top, p.y - shape.radius);
        right = Math.max(right, p.x + shape.radius);
        bottom = Math.max(bottom, p.y + shape.radius);
      }
    }
  }
  if (!Number.isFinite(left)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function hexToRgb(hex: string): Rgb {
  const cleaned = hex.trim().replace('#', '');
  const normalized = cleaned.length === 3
    ? cleaned.split('').map((c) => c + c).join('')
    : cleaned.padEnd(6, '0').slice(0, 6);
  const value = Number.parseInt(normalized, 16);
  if (!Number.isFinite(value)) return { r: 255, g: 255, b: 255 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}
