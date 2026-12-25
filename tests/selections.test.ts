import { describe, expect, it } from 'vitest';
import {
  countMask,
  createRect,
  createStroke,
  mapSelections,
  rasterizeSelections,
  maskBounds,
} from '../src/lib/selections';

describe('selection geometry', () => {
  it('rasterises a rectangle in original pixel coordinates and clips at edges', () => {
    const shape = createRect(7, 3, 5, 4, 'manual');
    const mask = rasterizeSelections([shape], 12, 10);
    expect(mask[3 * 12 + 7]).toBe(1);
    expect(mask[3 * 12 + 11]).toBe(1);
    expect(mask[6 * 12 + 11]).toBe(1);
    expect(mask[3 * 12 + 6]).toBe(0);
    expect(countMask(mask)).toBe(20);
    expect(maskBounds(mask, 12, 10)).toEqual({ x: 7, y: 3, width: 5, height: 4 });

    const clipped = rasterizeSelections([createRect(-2, -1, 5, 3, 'manual')], 10, 10);
    expect(countMask(clipped)).toBe(3 * 2);
  });

  it('rasterises brush strokes as round nibs along each segment', () => {
    const stroke = createStroke(
      [
        { x: 6, y: 6 },
        { x: 16, y: 6 },
      ],
      2,
      'manual',
    );
    const mask = rasterizeSelections([stroke], 24, 14);
    expect(mask[6 * 24 + 6]).toBe(1);
    expect(mask[6 * 24 + 11]).toBe(1);
    expect(mask[6 * 24 + 16]).toBe(1);
    expect(mask[4 * 24 + 11]).toBe(1);
    expect(mask[9 * 24 + 11]).toBe(0);
    expect(mask[6 * 24 + 20]).toBe(0);
  });

  it('maps rectangles and brush regions by independent X/Y ratios', () => {
    const source = [
      createRect(100, 50, 200, 40, 'auto'),
      createStroke(
        [
          { x: 100, y: 50 },
          { x: 300, y: 90 },
        ],
        10,
        'manual',
      ),
    ];
    const mapped = mapSelections(source, 1000, 500, 500, 1000);
    const rect = mapped[0];
    expect(rect.type).toBe('rect');
    if (rect.type === 'rect') {
      expect(rect.x).toBeCloseTo(50);
      expect(rect.y).toBeCloseTo(100);
      expect(rect.width).toBeCloseTo(100);
      expect(rect.height).toBeCloseTo(80);
      expect(rect.origin).toBe('manual');
    }
    const stroke = mapped[1];
    expect(stroke.type).toBe('stroke');
    if (stroke.type === 'stroke') {
      expect(stroke.points[0]).toEqual({ x: 50, y: 100 });
      expect(stroke.points[1]).toEqual({ x: 150, y: 180 });
      // X scale is 0.5, Y scale is 2; average scale is 1.25.
      expect(stroke.radius).toBeCloseTo(12.5);
    }
    expect(mapped[0].id).not.toBe(source[0].id);
    expect(mapped[1].id).not.toBe(source[1].id);
  });
});
