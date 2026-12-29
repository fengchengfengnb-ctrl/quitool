import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  fixture,
  importViaInput,
  selectThumb,
  trackPageErrors,
  waitForCardCount,
  waitForEditor,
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

function watchDetector(page: Page) {
  const activity: string[] = [];
  page.on('request', request => {
    if (request.url().includes('watermark-detector')) activity.push(request.url());
  });
  page.on('worker', worker => {
    if (worker.url().includes('detector.worker')) activity.push(worker.url());
  });
  return activity;
}

async function expectEmptyQueueSelections(page: Page, count: number) {
  await waitForCardCount(page, count);
  for (let index = count - 1; index >= 0; index--) {
    await selectThumb(page, index);
    await waitForEditor(page);
    await expect(page.locator('.selection-counter')).toContainText('尚未选择');
    await expect(page.getByTestId('repair-button')).toBeDisabled();
    await expect(page.locator('.candidate-chip, .detection-row')).toHaveCount(0);
  }
  await expect(page.locator('.thumb-card[data-detection="idle"][data-selection-count="0"]')).toHaveCount(count);
}

test('marked images stay unselected after single import, batch append and queue changes', async ({ page }) => {
  const errors = trackPageErrors(page);
  const activity = watchDetector(page);
  await page.goto('/');
  await importViaInput(page, [fixture(positiveFixtures[0])]);
  await expectEmptyQueueSelections(page, 1);
  await importViaInput(page, positiveFixtures.slice(1).map(fixture));
  await expectEmptyQueueSelections(page, positiveFixtures.length);
  expect(activity).toEqual([]);
  expect(errors).toEqual([]);
});

test('clean photos, subtitles and signs stay unselected on batch import', async ({ page }) => {
  const errors = trackPageErrors(page);
  const activity = watchDetector(page);
  await page.goto('/');
  await importViaInput(page, cleanFixtures.map(fixture));
  await expectEmptyQueueSelections(page, cleanFixtures.length);
  expect(activity).toEqual([]);
  expect(errors).toEqual([]);
});

test('drop and paste do not start detection or create selections', async ({ page }) => {
  const activity = watchDetector(page);
  await page.goto('/');
  const name = positiveFixtures[0];
  const bytes = readFileSync(fixture(name)).toString('base64');
  for (const event of ['drop', 'paste']) {
    await page.locator('.app').evaluate((app, { event, name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(bytes), ch => ch.charCodeAt(0))], name, { type: 'image/jpeg' }));
      if (event === 'drop') app.dispatchEvent(new DragEvent(event, { dataTransfer: data, bubbles: true }));
      else window.dispatchEvent(new ClipboardEvent(event, { clipboardData: data }));
    }, { event, name, bytes });
    await expectEmptyQueueSelections(page, event === 'drop' ? 1 : 2);
  }
  expect(activity).toEqual([]);
});
