import { describe, expect, it } from 'vitest';
import {
  baseName,
  buildZipFilename,
  effectiveFormat,
  exportFilename,
  isResultFresh,
  outputExtension,
  summarizeExport,
  uniqueFilename,
} from '../src/lib/export';
import type { ImageItem } from '../src/types';

function item(overrides: Partial<ImageItem> = {}): ImageItem {
  return {
    id: 'i',
    name: '照片.JPG',
    file: new File([], '照片.JPG'),
    blobUrl: 'blob:source',
    thumbUrl: 'blob:thumb',
    width: 100,
    height: 80,
    format: 'jpeg',
    selections: [],
    selectionVersion: 1,
    checked: true,
    detection: 'done',
    detectionMessage: '',
    autoSelectionCount: 0,
    ...overrides,
  };
}

describe('export naming and format rules', () => {
  it('keeps original extensions where valid and changes them on conversion', () => {
    expect(outputExtension('a.JPG', 'jpeg', 'original')).toBe('.JPG');
    expect(outputExtension('a.jpeg', 'jpeg', 'original')).toBe('.jpeg');
    expect(outputExtension('a.png', 'png', 'original')).toBe('.png');
    expect(outputExtension('a.webp', 'jpeg', 'original')).toBe('.jpg');
    expect(outputExtension('照片.png', 'png', 'jpg')).toBe('.jpg');
    expect(outputExtension('照片.jpg', 'jpeg', 'png')).toBe('.png');
    expect(effectiveFormat('png', 'original')).toBe('png');
    expect(effectiveFormat('jpeg', 'original')).toBe('jpeg');
    expect(effectiveFormat('png', 'jpg')).toBe('jpeg');
  });

  it('sanitises path separators and trailing dots from output base names', () => {
    expect(baseName('../a/b:c*?.jpg')).toBe('b_c__');
    expect(baseName('...')).toBe('图片');
    expect(baseName(' 相册.2026.png ')).toBe('相册.2026');
  });

  it('numbers duplicate ZIP names case-insensitively without overwriting', () => {
    const used = new Set<string>();
    expect(uniqueFilename('封面.jpg', used)).toBe('封面.jpg');
    expect(uniqueFilename('封面.jpg', used)).toBe('封面 (2).jpg');
    expect(uniqueFilename('封面.JPG', used)).toBe('封面 (3).JPG');
    const files = buildZipFilename(
      [
        item({ id: '1', name: '同名.png', format: 'png' }),
        item({ id: '2', name: '同名.jpg', format: 'jpeg' }),
        item({ id: '3', name: '同名.png', format: 'png' }),
      ],
      'jpg',
    );
    expect(files).toEqual(['同名.jpg', '同名 (2).jpg', '同名 (3).jpg']);
    expect(new Set(files.map((name) => name.toLowerCase())).size).toBe(3);
  });

  it('computes export success, failure and skip counts from checked fresh results', () => {
    const fresh = {
      blob: new Blob(),
      url: 'blob:r',
      mode: 'fast' as const,
      selectionVersion: 2,
      durationMs: 12,
      changedOutside: 0,
      changedInside: 3,
    };
    const items = [
      item({ id: 'ok', selectionVersion: 2, result: fresh }),
      item({ id: 'failed', error: '失败原因' }),
      item({ id: 'unprocessed', selections: [{ id: 'r', type: 'rect', x: 0, y: 0, width: 1, height: 1, origin: 'manual' }] }),
      item({ id: 'unchecked', checked: false, result: fresh }),
      item({ id: 'stale', selectionVersion: 3, result: fresh }),
    ];
    expect(isResultFresh(items[0], 'fast')).toBe(true);
    expect(isResultFresh(items[0], 'fine')).toBe(false);
    expect(summarizeExport(items, 'fast')).toEqual({ success: 1, failed: 1, skipped: 3, total: 5 });
  });

  it('builds pretty single names from actual content format', () => {
    expect(exportFilename(item({ name: '街景.jpeg', format: 'jpeg' }), 'original')).toBe('街景.jpeg');
    expect(exportFilename(item({ name: '街景.jpeg', format: 'jpeg' }), 'png')).toBe('街景.png');
    expect(exportFilename(item({ name: 'a?.png', format: 'png' }), 'jpg')).toBe('a_.jpg');
  });
});

