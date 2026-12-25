import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture, trackPageErrors, waitForCardCount } from './helpers';

test('desktop import: drag-and-drop and clipboard paste both create local queue items', async ({ page }) => {
  const errors = trackPageErrors(page);
  const base64 = (await readFile(fixture('gradient-watermark-light.jpg'))).toString('base64');
  await page.goto('/');

  const transfer = await page.evaluateHandle((data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const file = new File([bytes], '拖入测试.jpg', { type: 'image/jpeg' });
    const clipboard = new DataTransfer();
    clipboard.items.add(file);
    return clipboard;
  }, base64);
  await page.dispatchEvent('.app', 'dragenter', { dataTransfer: transfer });
  await expect(page.locator('.drop-overlay')).toBeVisible();
  await expect(page.locator('.drop-overlay')).toContainText('松手即可添加图片');
  await page.dispatchEvent('.app', 'drop', { dataTransfer: transfer });
  await waitForCardCount(page, 1);
  await expect(page.locator('.editor-title')).toHaveText('拖入测试.jpg');
  await expect(page.locator('.drop-overlay')).toHaveCount(0);

  await page.evaluate((data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const file = new File([bytes], '粘贴测试.jpg', { type: 'image/jpeg' });
    const clipboard = new DataTransfer();
    clipboard.items.add(file);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboard });
    window.dispatchEvent(event);
  }, base64);
  await waitForCardCount(page, 2);
  await expect(page.locator('.thumb-name')).toHaveText(['拖入测试.jpg', '粘贴测试.jpg']);
  expect(errors).toEqual([]);
});

test('unsupported input is rejected locally with a clear reason and no queue item', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-testid=file-input]').setInputFiles({
    name: '动图.webp',
    mimeType: 'image/webp',
    buffer: Buffer.from('RIFFxxxxWEBP'),
  });
  await expect(page.locator('.toast.error')).toContainText('仅支持静态 JPG、JPEG、PNG');
  await expect(page.locator('.thumb-card')).toHaveCount(0);
});

