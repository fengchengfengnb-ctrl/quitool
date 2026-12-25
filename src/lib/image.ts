import type { ItemFormat } from '../types';
import { clamp } from './selections';

export const MAX_IMAGE_PIXELS = 64_000_000;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const DETECTION_MAX_SIDE = 1280;
export const THUMBNAIL_MAX_SIDE = 260;

export interface DetectionBitmap {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface PreparedImport {
  width: number;
  height: number;
  format: ItemFormat;
  thumbnail: Blob;
  detection: DetectionBitmap;
}

interface DecodedSource {
  width: number;
  height: number;
  image: CanvasImageSource;
  close: () => void;
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('浏览器无法编码这张图片'));
      },
      type,
      quality,
    );
  });
}

async function decodeSource(blob: Blob): Promise<DecodedSource> {
  try {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return {
      width: bitmap.width,
      height: bitmap.height,
      image: bitmap,
      close: () => bitmap.close(),
    };
  } catch {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    try {
      await image.decode();
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        image,
        close: () => URL.revokeObjectURL(url),
      };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }
}

export type ImageValidation =
  | { ok: true; format: ItemFormat }
  | { ok: false; message: string };

/**
 * Validates the actual bytes rather than trusting the file extension or MIME
 * type. Only static JPEG and PNG inputs are accepted in V1.
 */
export async function validateImageFile(file: File): Promise<ImageValidation> {
  if (file.size === 0) return { ok: false, message: '文件为空' };
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: '文件超过 100 MB，请先缩小图片后再试' };
  }
  const head = new Uint8Array(await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer());
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { ok: true, format: 'jpeg' };
  }
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (head.length >= 8 && pngSignature.every((value, index) => head[index] === value)) {
    // APNG contains an acTL chunk before its first IDAT. Reject it because V1
    // explicitly handles only static images.
    let offset = 8;
    while (offset + 8 <= head.length) {
      const length =
        ((head[offset] << 24) | (head[offset + 1] << 16) | (head[offset + 2] << 8) | head[offset + 3]) >>> 0;
      const type = String.fromCharCode(head[offset + 4], head[offset + 5], head[offset + 6], head[offset + 7]);
      if (type === 'acTL') return { ok: false, message: '暂不支持动态 PNG，请使用静态图片' };
      if (type === 'IDAT') break;
      offset += 12 + Math.min(length, head.length);
    }
    return { ok: true, format: 'png' };
  }
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (type.includes('gif') || type.includes('webp') || /\.(gif|webp|heic|heif|bmp|tiff?)$/.test(name)) {
    return { ok: false, message: 'V1 仅支持静态 JPG、JPEG、PNG 图片' };
  }
  return { ok: false, message: '无法识别文件内容，请使用静态 JPG、JPEG 或 PNG 图片' };
}

export async function prepareImport(file: File, format: ItemFormat): Promise<PreparedImport> {
  const source = await decodeSource(file);
  try {
    if (!source.width || !source.height) throw new Error('图片尺寸无效');
    if (source.width * source.height > MAX_IMAGE_PIXELS) {
      throw new Error('图片超过 6400 万像素，V1 无法安全处理');
    }
    const { width, height } = source;

    const thumbScale = Math.min(1, THUMBNAIL_MAX_SIDE / Math.max(width, height));
    const thumbWidth = Math.max(1, Math.round(width * thumbScale));
    const thumbHeight = Math.max(1, Math.round(height * thumbScale));
    const thumbCanvas = makeCanvas(thumbWidth, thumbHeight);
    const thumbContext = thumbCanvas.getContext('2d', { alpha: false });
    if (!thumbContext) throw new Error('当前浏览器不支持 Canvas');
    thumbContext.imageSmoothingEnabled = true;
    thumbContext.imageSmoothingQuality = 'high';
    thumbContext.fillStyle = '#f5f5f7';
    thumbContext.fillRect(0, 0, thumbWidth, thumbHeight);
    thumbContext.drawImage(source.image, 0, 0, thumbWidth, thumbHeight);
    const thumbnail = await canvasToBlob(thumbCanvas, 'image/jpeg', 0.84);

    const detectionScale = Math.min(1, DETECTION_MAX_SIDE / Math.max(width, height));
    const detectionWidth = Math.max(1, Math.round(width * detectionScale));
    const detectionHeight = Math.max(1, Math.round(height * detectionScale));
    const detectionCanvas = makeCanvas(detectionWidth, detectionHeight);
    const detectionContext = detectionCanvas.getContext('2d', { willReadFrequently: true });
    if (!detectionContext) throw new Error('当前浏览器不支持 Canvas');
    detectionContext.imageSmoothingEnabled = true;
    detectionContext.imageSmoothingQuality = 'high';
    detectionContext.drawImage(source.image, 0, 0, detectionWidth, detectionHeight);
    const detectionData = detectionContext.getImageData(0, 0, detectionWidth, detectionHeight);
    return {
      width,
      height,
      format,
      thumbnail,
      detection: {
        data: detectionData.data,
        width: detectionWidth,
        height: detectionHeight,
      },
    };
  } finally {
    source.close();
  }
}

export async function decodeFileToImageData(
  file: Blob,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const source = await decodeSource(file);
  try {
    const canvas = makeCanvas(source.width, source.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('当前浏览器不支持 Canvas');
    context.drawImage(source.image, 0, 0, source.width, source.height);
    const pixels = context.getImageData(0, 0, source.width, source.height);
    return { data: pixels.data, width: pixels.width, height: pixels.height };
  } finally {
    source.close();
  }
}

export async function pixelsToPngBlob(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Blob> {
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器不支持 Canvas');
  const imageData = new ImageData(new Uint8ClampedArray(pixels), width, height);
  context.putImageData(imageData, 0, 0);
  return canvasToBlob(canvas, 'image/png');
}

export function hexToRgbString(hex: string): string {
  const value = hex.replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((part) => part + part).join('')
    : value.padEnd(6, '0').slice(0, 6);
  const number = Number.parseInt(normalized, 16);
  if (!Number.isFinite(number)) return '#ffffff';
  return `rgb(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255})`;
}

export async function encodeJpegFromResult(
  resultBlob: Blob,
  quality: number,
  background: string,
): Promise<Blob> {
  const source = await decodeSource(resultBlob);
  try {
    const canvas = makeCanvas(source.width, source.height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('当前浏览器不支持 Canvas');
    // White is the default; a user-selected colour is visible in the JPG
    // background preview and is used for every transparent pixel.
    context.fillStyle = hexToRgbString(background);
    context.fillRect(0, 0, source.width, source.height);
    context.drawImage(source.image, 0, 0, source.width, source.height);
    return canvasToBlob(canvas, 'image/jpeg', clamp(quality / 100, 0.4, 1));
  } finally {
    source.close();
  }
}

