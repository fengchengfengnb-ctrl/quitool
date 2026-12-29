import { expect, test, type Page } from '@playwright/test';
import { fixture, importViaInput, waitForCardCount, selectGradientWatermark } from './helpers';

async function dragAcross(page: Page) {
  const box = await page.getByTestId('mode-thumb').boundingBox();
  if (!box) throw new Error('Missing mode thumb');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 1.35, y, { steps: 5 });
  await expect(page.getByTestId('mode-switch')).toHaveAttribute('data-phase', 'dragging');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
  await selectGradientWatermark(page);
});

test('preview and cancellation retain the result until a different mode is confirmed', async ({ page }) => {
  const track = page.getByRole('radiogroup', { name: '修复方式' });
  const fast = page.getByTestId('mode-fast');
  const result = page.getByTestId('download-current');
  await page.getByTestId('repair-button').click();
  await expect(result).toBeEnabled();
  await fast.click();
  for (const interrupt of [
    () => page.keyboard.press('Escape'),
    () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    () => track.evaluate(el => el.releasePointerCapture(1)),
  ]) {
    await expect(track).toHaveAttribute('data-phase', 'idle');
    await dragAcross(page);
    await interrupt();
    await page.mouse.up();
    await expect(fast).toBeChecked();
    await expect(result).toBeEnabled();
  }
  await expect(track).toHaveAttribute('data-phase', 'idle');
  await dragAcross(page);
  await expect(fast).toBeChecked();
  await expect(result).toBeEnabled();
  await page.mouse.up();
  await expect(page.getByTestId('mode-fine')).toBeChecked();
  await expect(result).toBeDisabled();
  await expect(page.locator('.toast-text').filter({ hasText: '旧结果已作废' })).toHaveCount(1);
});

test('starting a repair during a drag discards the gesture', async ({ page }) => {
  await dragAcross(page);
  await page.getByTestId('repair-button').evaluate((el: HTMLButtonElement) => el.click());
  await expect(page.getByTestId('mode-fine')).toBeDisabled();
  await expect(page.getByTestId('download-current')).toBeEnabled();
  await page.mouse.up();
  await expect(page.getByTestId('mode-fast')).toBeChecked();
  await expect(page.getByTestId('download-current')).toBeEnabled();
});

test('keyboard focus and rapid changes stay synchronized with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fast = page.getByTestId('mode-fast');
  const fine = page.getByTestId('mode-fine');
  await fast.press('ArrowRight');
  await expect(fine).toBeFocused();
  await fine.press('Home');
  await expect(fast).toBeFocused();
  await fast.press('End');
  await expect(fine).toBeChecked();
  for (const radio of [fast, fine, fast]) await radio.click();
  await expect(fast).toBeChecked();
  await expect(page.getByTestId('mode-switch')).toHaveAttribute('data-phase', 'idle');
  await expect(page.getByTestId('repair-button')).toHaveText('快速修复');
});

test.describe('mobile repair selector', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('vertical scrolling leaves the mode unchanged and horizontal dragging commits on release', async ({ page }) => {
    const track = page.getByTestId('mode-switch');
    const fast = page.getByTestId('mode-fast');
    const fine = page.getByTestId('mode-fine');
    const cdp = await page.context().newCDPSession(page);
    await track.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(track).toBeInViewport();

    async function swipe(dx: number, dy: number) {
      const box = await fast.boundingBox();
      if (!box) throw new Error('Missing mode radio');
      for (let step = 0; step <= 8; step++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: step === 0 ? 'touchStart' : 'touchMove',
          touchPoints: [{
            x: box.x + box.width / 2 + dx * step / 8,
            y: box.y + box.height / 2 + dy * step / 8,
          }],
        });
      }
      if (dx) {
        await expect(track).toHaveAttribute('data-phase', 'dragging');
        await expect(fast).toBeChecked();
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }

    await swipe(145, 0);
    await expect(fine).toBeChecked();
    await expect(track).toHaveAttribute('data-phase', 'idle');
    const before = await page.evaluate(() => scrollY);
    await swipe(0, -140);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
    await expect(fine).toBeChecked();
  });
});

test('a batch locks both modes and cancels a drag already in progress', async ({ page }) => {
  await importViaInput(page, [fixture('pavement-watermark-light.jpg')]);
  await waitForCardCount(page, 2);
  await page.getByTestId('open-apply').click();
  await page.getByRole('button', { name: /应用选区/ }).click();
  await expect(page.locator('.thumb-selection')).toHaveCount(2);
  await dragAcross(page);
  await page.getByTestId('batch-process').evaluate((el: HTMLButtonElement) => el.click());
  await expect(page.getByTestId('mode-fast')).toBeDisabled();
  await expect(page.getByTestId('mode-fine')).toBeDisabled();
  await page.mouse.up();
  await expect(page.locator('.status-pill.done')).toHaveCount(2);
  await expect(page.getByTestId('mode-fast')).toBeChecked();
  await expect(page.getByTestId('mode-fine')).toBeEnabled();
});
