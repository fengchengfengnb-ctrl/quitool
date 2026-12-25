import { zip } from 'fflate';
import type { ExportSettings, ImageItem, ItemFormat, RepairMode } from '../types';
import { encodeJpegFromResult } from './image';

export type EffectiveFormat = 'jpeg' | 'png';

export interface ExportSummary {
  success: number;
  failed: number;
  skipped: number;
  total: number;
}

export interface ZipBuildResult {
  blob: Blob | null;
  exported: number;
  failed: number;
  skipped: number;
  names: string[];
  errors: string[];
}

export function isResultFresh(item: ImageItem, mode: RepairMode): boolean {
  return (
    !!item.result &&
    item.result.selectionVersion === item.selectionVersion &&
    item.result.mode === mode
  );
}

export function effectiveFormat(
  itemFormat: ItemFormat,
  setting: ExportSettings['format'],
): EffectiveFormat {
  if (setting === 'jpg') return 'jpeg';
  if (setting === 'png') return 'png';
  return itemFormat;
}

export function outputExtension(
  originalName: string,
  itemFormat: ItemFormat,
  setting: ExportSettings['format'],
): string {
  const effective = effectiveFormat(itemFormat, setting);
  const originalExtension = originalName.match(/\.[^./\\]+$/)?.[0] ?? '';
  if (setting === 'original') {
    if (effective === 'jpeg' && /^\.(jpe?g)$/i.test(originalExtension)) return originalExtension;
    if (effective === 'png' && /^\.png$/i.test(originalExtension)) return originalExtension;
  }
  return effective === 'jpeg' ? '.jpg' : '.png';
}

export function baseName(name: string): string {
  let base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
  base = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (!base || base === '.' || base === '..') base = '图片';
  return base;
}

export function exportFilename(
  item: Pick<ImageItem, 'name' | 'format'>,
  setting: ExportSettings['format'],
): string {
  return `${baseName(item.name)}${outputExtension(item.name, item.format, setting)}`;
}

export function uniqueFilename(name: string, usedLowercase: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  let counter = 2;
  while (usedLowercase.has(candidate.toLowerCase())) {
    candidate = `${stem} (${counter})${extension}`;
    counter += 1;
  }
  usedLowercase.add(candidate.toLowerCase());
  return candidate;
}

export function buildZipFilename(items: ImageItem[], setting: ExportSettings['format']): string[] {
  const used = new Set<string>();
  return items.map((item) => uniqueFilename(exportFilename(item, setting), used));
}

export function summarizeExport(items: ImageItem[], mode: RepairMode): ExportSummary {
  let success = 0;
  let failed = 0;
  for (const item of items) {
    if (item.checked && isResultFresh(item, mode)) success += 1;
    else if (item.checked && item.error) failed += 1;
  }
  return {
    success,
    failed,
    skipped: items.length - success - failed,
    total: items.length,
  };
}

/**
 * Encodes exactly one result. PNG output reuses the lossless session result
 * directly; JPG output is painted onto the chosen background (white by
 * default) and encoded with the user's quality slider.
 */
export async function encodeItemResult(
  item: ImageItem,
  settings: ExportSettings,
): Promise<Blob> {
  if (!item.result) throw new Error('这张图片还没有可导出的结果');
  if (effectiveFormat(item.format, settings.format) === 'png') return item.result.blob;
  return encodeJpegFromResult(item.result.blob, settings.quality, settings.background);
}

function zipAsync(
  files: Record<string, Uint8Array>,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip(files, { level: 0 }, (error, data) => {
      if (error) reject(error);
      else resolve(data);
    });
  });
}

export async function buildZip(
  items: ImageItem[],
  mode: RepairMode,
  settings: ExportSettings,
  onProgress?: (finished: number, total: number) => void,
): Promise<ZipBuildResult> {
  const eligible = items.filter((item) => item.checked && isResultFresh(item, mode));
  const names = buildZipFilename(eligible, settings.format);
  const files: Record<string, Uint8Array> = {};
  const errors: string[] = [];
  let exported = 0;
  let failed = 0;
  let actualFailed = 0;

  for (let index = 0; index < eligible.length; index += 1) {
    const item = eligible[index];
    try {
      const blob = await encodeItemResult(item, settings);
      files[names[index]] = new Uint8Array(await blob.arrayBuffer());
      exported += 1;
    } catch (error) {
      failed += 1;
      actualFailed += 1;
      errors.push(`${item.name}：${error instanceof Error ? error.message : String(error)}`);
    }
    onProgress?.(index + 1, eligible.length);
    // Let the progress label paint between potentially large encodes.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (exported === 0) {
    return { blob: null, exported, failed: actualFailed, skipped: items.length - exported - actualFailed, names, errors };
  }
  const zipped = await zipAsync(files);
  return {
    blob: new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }),
    exported,
    failed,
    skipped: items.length - exported - failed,
    names: Object.keys(files),
    errors,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
