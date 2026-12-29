import { expect, test } from '@playwright/test';
import {
  selectGradientWatermark,
  fixture,
  importViaInput,
  trackPageErrors,
  waitForCardCount,
  waitForEditor,
} from './helpers';

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

test('mobile layout keeps the toolbar at the bottom, avoids overflow and runs batch jobs serially', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = trackPageErrors(page);
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  expect(await page.locator('.upload-hint.mobile-only').evaluate((element) => getComputedStyle(element).display)).toBe(
    'block',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('[data-testid=choose-images]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(fixture('gradient-watermark-light.jpg'));
  await waitForCardCount(page, 1);
  await waitForEditor(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  const viewport = await page.locator('[data-testid=editor-viewport]').boundingBox();
  const toolbar = await page.locator('.editor-toolbar').boundingBox();
  if (!viewport || !toolbar) throw new Error('Mobile editor UI is missing');
  // The toolbar is re-ordered after the image viewport by the small-screen CSS.
  expect(toolbar.y).toBeGreaterThanOrEqual(viewport.y + viewport.height - 1);

  await importViaInput(page, [
    fixture('pavement-watermark-light.jpg'),
    fixture('exif-oriented.jpg'),
  ]);
  await waitForCardCount(page, 3);
  await expect(page.locator('.thumb-card[data-selection-count="0"]')).toHaveCount(3);
  await selectGradientWatermark(page);
  await page.getByTestId('open-apply').click();
  await page.getByRole('button', { name: /应用选区/ }).click();
  await expect(page.locator('.thumb-selection')).toHaveCount(3);

  await page.evaluate(() => {
    const holder = window as unknown as { __mobileMaxProcessing?: number; __mobileObserver?: MutationObserver };
    holder.__mobileMaxProcessing = 0;
    holder.__mobileObserver = new MutationObserver(() => {
      const count = document.querySelectorAll('.status-pill.processing').length;
      if (count > (holder.__mobileMaxProcessing ?? 0)) holder.__mobileMaxProcessing = count;
    });
    holder.__mobileObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
  await page.locator('[data-testid=batch-process]').scrollIntoViewIfNeeded();
  await page.locator('[data-testid=batch-process]').click();
  await page.waitForSelector('.batch-progress.completed', { timeout: 120_000 });
  const maxProcessing = await page.evaluate(() => {
    const holder = window as unknown as { __mobileMaxProcessing?: number; __mobileObserver?: MutationObserver };
    holder.__mobileObserver?.disconnect();
    return holder.__mobileMaxProcessing ?? 0;
  });
  expect(maxProcessing).toBeGreaterThan(0);
  expect(maxProcessing).toBeLessThanOrEqual(1);
  await expect(page.locator('.status-pill.done')).toHaveCount(3);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('touch gestures: one finger draws a selection, two fingers pinch-zoom without leaving a selection', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
  await waitForCardCount(page, 1);
  await waitForEditor(page);
  await expect(page.locator('.selection-counter')).toContainText('尚未选择');

  const cdp = await context.newCDPSession(page);
  const stage = await page.locator('.image-stage').boundingBox();
  if (!stage) throw new Error('Stage missing');
  const start = { x: stage.x + stage.width * 0.3, y: stage.y + stage.height * 0.3, id: 3 };
  const end = { x: stage.x + stage.width * 0.55, y: stage.y + stage.height * 0.52, id: 3 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (let step = 1; step <= 5; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: start.x + ((end.x - start.x) * step) / 5,
          y: start.y + ((end.y - start.y) * step) / 5,
          id: 3,
        },
      ],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  await expect(page.locator('.zoom-readout')).toHaveText('100%');

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.selection-counter')).toContainText('尚未选择');
  const viewport = await page.locator('[data-testid=editor-viewport]').boundingBox();
  if (!viewport) throw new Error('Viewport missing');
  const cx = viewport.x + viewport.width / 2;
  const cy = viewport.y + viewport.height / 2;
  const twoFingers = (offset: number) => [
    { x: cx - offset, y: cy, id: 1, radiusX: 2, radiusY: 2, force: 1 },
    { x: cx + offset, y: cy, id: 2, radiusX: 2, radiusY: 2, force: 1 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: twoFingers(25) });
  for (let step = 1; step <= 5; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: twoFingers(25 + step * 8),
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.zoom-readout')).not.toHaveText('100%');
  // Pinch must never leave a stray selection behind.
  await expect(page.locator('.selection-counter')).toContainText('尚未选择');
});
