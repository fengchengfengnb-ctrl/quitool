import { expect, test as base, type Locator } from '@playwright/test';
import { fixture, importViaInput, selectGradientWatermark } from './helpers';

async function hitPoint(button: Locator) {
  await expect(button).toBeInViewport();
  const point = await button.evaluate(el => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    return { x, y, hit: document.elementFromPoint(x, y) === el };
  });
  expect(point.hit).toBe(true);
  return { x: point.x, y: point.y };
}

for (const engine of ['chromium', 'webkit'] as const) {
  const test = base.extend({
    browser: async ({ playwright }, use) => {
      const browser = await playwright[engine].launch({ channel: engine === 'webkit' ? 'webkit' : 'chrome' });
      try {
        await use(browser);
      } finally {
        await browser.close();
      }
    },
  });
  test.describe(engine, () => {
    test.use({ hasTouch: true, isMobile: true });

    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      test(`${width}px taps, cancelled preview and confirmed drag`, async ({ page, browser }) => {
        expect(browser.browserType().name()).toBe(engine);
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
        const track = page.getByTestId('mode-switch');
        const fine = page.getByTestId('mode-fine');
        const fast = page.getByTestId('mode-fast');
        const result = page.getByTestId('download-current');
        const description = page.getByTestId('mode-description');
        await expect(fast).toBeChecked();
        await expect(description).toContainText('纯色');
        expect(await page.evaluate(() => innerWidth)).toBe(width);
        if (width === 430) {
          await expect(page.locator('.toast.success')).toBeVisible();
          expect(await page.evaluate(() => scrollY)).toBe(0);
        } else {
          await track.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        }
        const tap = await hitPoint(fine);
        await page.touchscreen.tap(tap.x, tap.y);
        await expect(fine).toBeChecked();
        await expect(description).toContainText('纹理');
        await expect(page.getByTestId('repair-button')).toHaveText('精细修复');
        await fast.tap();
        await expect(fast).toBeChecked();
        await selectGradientWatermark(page);
        await page.getByTestId('repair-button').tap();
        await expect(result).toBeEnabled({ timeout: 30000 });
        await track.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(track).toHaveAttribute('data-phase', 'idle');
        // Playwright WebKit exposes taps only on touchscreen. Use its native mouse for drags.
        const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
        for (const cancel of [true, false]) {
          const start = await hitPoint(fast);
          const end = await hitPoint(fine);
          if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
          } else {
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
            await page.mouse.move(end.x, end.y, { steps: 5 });
          }
          await expect(track).toHaveAttribute('data-phase', 'dragging');
          await expect(fast).toBeChecked();
          await expect(result).toBeEnabled();
          if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
          } else {
            if (cancel) await page.keyboard.press('Escape');
            await page.mouse.up();
          }
          await expect(track).toHaveAttribute('data-phase', 'idle');
          if (cancel) {
            await expect(fast).toBeChecked();
            await expect(result).toBeEnabled();
            await expect(page.locator('.stage-result')).toBeVisible();
          } else {
            await expect(fine).toBeChecked();
            await expect(result).toBeDisabled();
            await expect(page.locator('.toast-text').filter({ hasText: '旧结果已作废' })).toHaveCount(1);
          }
        }
      });
    }
  });
}
