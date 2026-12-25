import { expect, test } from '@playwright/test';
import {
  fixture,
  importViaInput,
  selectThumb,
  trackPageErrors,
  waitForCardCount,
  waitForCurrentDetection,
} from './helpers';

const positiveFixtures = [
  'gradient-watermark-light.jpg',
  'pavement-watermark-light.jpg',
  'texture-watermark-light.jpg',
  'coffee-watermark-light.jpg',
  'street-watermark-light.jpg',
  'street-watermark-dark.jpg',
  'exif-oriented.jpg',
];

const cleanFixtures = [
  'coffee-shop-clean.jpg',
  'street-clean.jpg',
  'pavement-clean.jpg',
  'subtitle-clean.jpg',
  'station-sign.jpg',
];

test('corner detector finds the marked fixtures, including a dark watermark and EXIF-rotated portrait', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = trackPageErrors(page);
  await page.goto('/');
  for (let index = 0; index < positiveFixtures.length; index += 1) {
    await importViaInput(page, [fixture(positiveFixtures[index])]);
    await waitForCardCount(page, index + 1);
    await selectThumb(page, index);
    await waitForCurrentDetection(page);
    await expect(page.locator('.candidate-chip').first()).toBeVisible();
    await expect(page.locator('.detection-row')).toContainText('已标出');
    const count = await page.locator('.thumb-card').nth(index).getAttribute('data-selection-count');
    expect(Number(count)).toBeGreaterThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test('clean photos, a subtitle, a station sign and a shop sign do not receive automatic candidates', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = trackPageErrors(page);
  await page.goto('/');
  for (let index = 0; index < cleanFixtures.length; index += 1) {
    await importViaInput(page, [fixture(cleanFixtures[index])]);
    await waitForCardCount(page, index + 1);
    await selectThumb(page, index);
    await waitForCurrentDetection(page);
    await expect(page.locator('.candidate-chip')).toHaveCount(0);
    await expect(page.locator('.detection-row')).toContainText('未发现高置信度水印候选');
    const count = await page.locator('.thumb-card').nth(index).getAttribute('data-selection-count');
    expect(count).toBe('0');
  }
  expect(errors).toEqual([]);
});

