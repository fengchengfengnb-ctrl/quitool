import { clamp, createRect } from './selections';
import type { RectSelection } from '../types';

export interface WatermarkCandidate {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export const DETECTOR_INPUT_SIZE = 640;
export const DETECTOR_CONFIDENCE = 0.25;

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CornerCode = 'tl' | 'tr' | 'bl' | 'br';

export interface CornerCrop extends Rectangle {
  code: CornerCode;
  label: string;
}

/**
 * The detector works on four enlarged corner crops instead of one letterboxed
 * full-frame pass: a small corner watermark becomes roughly twice as large,
 * which made detection markedly more reliable in our sample tests.
 */
export function cornerCrops(width: number, height: number): CornerCrop[] {
  const cw = Math.max(1, Math.min(width, Math.round(width * 0.5)));
  const ch = Math.max(1, Math.min(height, Math.round(height * 0.32)));
  return [
    { code: 'tl', label: '左上', x: 0, y: 0, width: cw, height: ch },
    { code: 'tr', label: '右上', x: width - cw, y: 0, width: cw, height: ch },
    { code: 'bl', label: '左下', x: 0, y: height - ch, width: cw, height: ch },
    { code: 'br', label: '右下', x: width - cw, y: height - ch, width: cw, height: ch },
  ];
}

export interface PreparedCorner {
  crop: CornerCrop;
  /** Planar RGB float32, NCHW, values 0..1, padded to 640×640. */
  input: Float32Array;
  resizedWidth: number;
  resizedHeight: number;
  offsetX: number;
  offsetY: number;
  scale: number;
}

/**
 * Bilinear crop + letterbox resize to the 640×640 detector input. Implemented
 * in plain JS because it runs inside a Web Worker in every target browser.
 */
export function prepareCornerInput(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  crop: CornerCrop,
  size = DETECTOR_INPUT_SIZE,
): PreparedCorner {
  const scale = Math.min(size / crop.width, size / crop.height);
  const resizedWidth = Math.max(1, Math.round(crop.width * scale));
  const resizedHeight = Math.max(1, Math.round(crop.height * scale));
  const offsetX = Math.floor((size - resizedWidth) / 2);
  const offsetY = Math.floor((size - resizedHeight) / 2);
  const input = new Float32Array(3 * size * size);
  const plane = size * size;
  const maxX = width - 1;
  const maxY = height - 1;

  for (let y = 0; y < resizedHeight; y += 1) {
    const sy = clamp(crop.y + ((y + 0.5) / scale - 0.5), 0, maxY);
    const y0 = Math.floor(sy);
    const y1 = Math.min(maxY, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < resizedWidth; x += 1) {
      const sx = clamp(crop.x + ((x + 0.5) / scale - 0.5), 0, maxX);
      const x0 = Math.floor(sx);
      const x1 = Math.min(maxX, x0 + 1);
      const fx = sx - x0;
      const i00 = (y0 * width + x0) * 4;
      const i10 = (y0 * width + x1) * 4;
      const i01 = (y1 * width + x0) * 4;
      const i11 = (y1 * width + x1) * 4;
      const destination = (offsetY + y) * size + offsetX + x;
      for (let channel = 0; channel < 3; channel += 1) {
        const top = rgba[i00 + channel] * (1 - fx) + rgba[i10 + channel] * fx;
        const bottom = rgba[i01 + channel] * (1 - fx) + rgba[i11 + channel] * fx;
        input[channel * plane + destination] = (top * (1 - fy) + bottom * fy) / 255;
      }
    }
  }

  return { crop, input, resizedWidth, resizedHeight, offsetX, offsetY, scale };
}

interface RawDetectorDetection {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  score: number;
}

/**
 * YOLO26 detector output for the exported model is [1, 300, 6] with
 * [x1, y1, x2, y2, watermarkProbability, classId] in 640-pixel input space.
 */
export function decodeDetectorOutput(
  output: Float32Array | Uint8Array | number[],
  dims: readonly number[],
): RawDetectorDetection[] {
  const rows = dims.length === 3 ? dims[1] : 300;
  const columns = dims.length === 3 ? dims[2] : 6;
  const detections: RawDetectorDetection[] = [];
  for (let row = 0; row < rows; row += 1) {
    const offset = row * columns;
    const score = Number(output[offset + 4]);
    if (!(score >= DETECTOR_CONFIDENCE)) continue;
    if (columns >= 6 && Number(output[offset + 5]) !== 0) continue;
    detections.push({
      x1: Number(output[offset]),
      y1: Number(output[offset + 1]),
      x2: Number(output[offset + 2]),
      y2: Number(output[offset + 3]),
      score,
    });
  }
  return detections
    .filter((d) => d.x2 - d.x1 >= 5 && d.y2 - d.y1 >= 2)
    .sort((a, b) => b.score - a.score);
}

/**
 * Maps model input coordinates back to the small detection copy (before it is
 * scaled back to the original image). Boxes are clamped to the crop.
 */
export function mapDetectionToImage(
  detection: RawDetectorDetection,
  prepared: PreparedCorner,
  imageWidth: number,
  imageHeight: number,
): WatermarkCandidate | null {
  const x1 = prepared.crop.x + (detection.x1 - prepared.offsetX) / prepared.scale;
  const y1 = prepared.crop.y + (detection.y1 - prepared.offsetY) / prepared.scale;
  const x2 = prepared.crop.x + (detection.x2 - prepared.offsetX) / prepared.scale;
  const y2 = prepared.crop.y + (detection.y2 - prepared.offsetY) / prepared.scale;
  const left = clamp(Math.floor(Math.min(x1, x2)), 0, imageWidth);
  const top = clamp(Math.floor(Math.min(y1, y2)), 0, imageHeight);
  const right = clamp(Math.ceil(Math.max(x1, x2)), 0, imageWidth);
  const bottom = clamp(Math.ceil(Math.max(y1, y2)), 0, imageHeight);
  if (right - left < 6 || bottom - top < 3) return null;
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    confidence: Math.round(detection.score * 1000) / 1000,
  };
}

function intersectionOverUnion(a: WatermarkCandidate, b: WatermarkCandidate): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const intersection = (x2 - x1) * (y2 - y1);
  return intersection / (a.width * a.height + b.width * b.height - intersection);
}

export function nonMaximumSuppression(
  candidates: WatermarkCandidate[],
  iouThreshold = 0.4,
  maxCount = 4,
): WatermarkCandidate[] {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const accepted: WatermarkCandidate[] = [];
  for (const candidate of sorted) {
    if (accepted.some((existing) => intersectionOverUnion(existing, candidate) > iouThreshold)) {
      continue;
    }
    accepted.push(candidate);
    if (accepted.length >= maxCount) break;
  }
  return accepted;
}

/**
 * Converts detection-copy coordinates to editable rectangles in original image
 * coordinates. A small safety margin covers anti-aliased glyph edges. The
 * actual rectangles — including this margin — are what the UI displays and
 * what gets repaired.
 */
export function candidatesToSelections(
  candidates: WatermarkCandidate[],
  detectionWidth: number,
  detectionHeight: number,
  originalWidth: number,
  originalHeight: number,
): RectSelection[] {
  const scaleX = originalWidth / detectionWidth;
  const scaleY = originalHeight / detectionHeight;
  return candidates.map((candidate) => {
    const padX = Math.max(2, 3 * scaleX);
    const padY = Math.max(2, 3 * scaleY);
    const left = Math.max(0, candidate.x * scaleX - padX);
    const top = Math.max(0, candidate.y * scaleY - padY);
    const right = Math.min(originalWidth, (candidate.x + candidate.width) * scaleX + padX);
    const bottom = Math.min(originalHeight, (candidate.y + candidate.height) * scaleY + padY);
    return createRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top), 'auto');
  });
}

