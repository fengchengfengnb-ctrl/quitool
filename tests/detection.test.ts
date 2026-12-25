import { describe, expect, it } from 'vitest';
import {
  candidatesToSelections,
  cornerCrops,
  decodeDetectorOutput,
  DETECTOR_CONFIDENCE,
  mapDetectionToImage,
  nonMaximumSuppression,
  prepareCornerInput,
  type PreparedCorner,
} from '../src/lib/detection';

describe('local watermark detector post-processing', () => {
  const emptyOutput = () => new Float32Array(300 * 6);

  it('creates four half-width, ~one-third-height corner crops', () => {
    const crops = cornerCrops(1280, 720);
    expect(crops.map((crop) => crop.code)).toEqual(['tl', 'tr', 'bl', 'br']);
    for (const crop of crops) {
      expect(crop.width).toBe(640);
      expect(crop.height).toBe(230);
    }
    expect(crops[0]).toMatchObject({ x: 0, y: 0 });
    expect(crops[3]).toMatchObject({ x: 640, y: 490 });
  });

  it('decodes YOLO [x1,y1,x2,y2,score,class] rows and filters by score/class', () => {
    const output = emptyOutput();
    // high-confidence watermark
    output.set([500, 250, 620, 300, 0.84, 0], 0);
    // same class below threshold
    output.set([10, 10, 100, 40, DETECTOR_CONFIDENCE - 0.01, 0], 6);
    // another class above threshold
    output.set([20, 20, 90, 50, 0.99, 1], 12);
    // malformed/tiny box
    output.set([30, 30, 33, 30, 0.99, 0], 18);
    const rows = decodeDetectorOutput(output, [1, 300, 6]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ x1: 500, y1: 250, x2: 620, y2: 300 });
    expect(rows[0].score).toBeCloseTo(0.84);
  });

  it('maps a padded 640 input box back to the corner crop', () => {
    const prepared: PreparedCorner = {
      crop: { code: 'br', label: '右下', x: 640, y: 490, width: 640, height: 230 },
      input: new Float32Array(3 * 640 * 640),
      resizedWidth: 640,
      resizedHeight: 230,
      offsetX: 0,
      offsetY: 205,
      scale: 1,
    };
    const candidate = mapDetectionToImage(
      { x1: 380, y1: 300, x2: 600, y2: 340, score: 0.8 },
      prepared,
      1280,
      720,
    );
    expect(candidate).toMatchObject({ x: 1020, y: 585, width: 220, height: 40 });
  });

  it('places the resized corner image in the centre of the letterbox', () => {
    const rgba = new Uint8ClampedArray(100 * 80 * 4).fill(255);
    const crop = { code: 'tl' as const, label: '左上', x: 0, y: 0, width: 50, height: 40 };
    const prepared = prepareCornerInput(rgba, 100, 80, crop);
    expect(prepared.input).toHaveLength(3 * 640 * 640);
    expect(prepared.resizedWidth).toBe(640);
    expect(prepared.resizedHeight).toBe(512);
    expect(prepared.offsetY).toBe(64);
    const inside = (64 + 10) * 640 + 5;
    expect(prepared.input[inside]).toBe(1);
    expect(prepared.input[5]).toBe(0);
  });

  it('suppresses overlapping boxes and keeps the strongest one', () => {
    const accepted = nonMaximumSuppression([
      { x: 100, y: 100, width: 120, height: 30, confidence: 0.7 },
      { x: 102, y: 101, width: 118, height: 29, confidence: 0.9 },
      { x: 10, y: 10, width: 60, height: 20, confidence: 0.8 },
    ]);
    expect(accepted).toHaveLength(2);
    expect(accepted[0].confidence).toBe(0.9);
    expect(accepted[1].confidence).toBe(0.8);
  });

  it('scales candidate boxes into original pixels, clamps and pads them', () => {
    const selections = candidatesToSelections(
      [{ x: 620, y: 470, width: 20, height: 10, confidence: 0.9 }],
      640,
      480,
      1280,
      960,
    );
    expect(selections).toHaveLength(1);
    expect(selections[0]).toMatchObject({ type: 'rect', origin: 'auto' });
    if (selections[0].type === 'rect') {
      expect(selections[0].x).toBeCloseTo(1234);
      expect(selections[0].x + selections[0].width).toBe(1280);
      expect(selections[0].y).toBeCloseTo(934);
      expect(selections[0].y + selections[0].height).toBe(960);
    }
  });
});
