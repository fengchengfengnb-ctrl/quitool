import { expect, test } from '@playwright/test';
import {
  chooseTool,
  drawRectOnImage,
  fixture,
  importViaInput,
  waitForCardCount,
  waitForCurrentDetection,
} from './helpers';

test('fine model load failure explains the reason and the failed item can be retried', async ({
  page,
}) => {
  let modelRequests = 0;
  await page.route('**/models/migan.onnx', async (route) => {
    modelRequests += 1;
    if (modelRequests === 1) await route.abort('failed');
    else await route.continue();
  });
  await page.goto('/');
  await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);
  await page.locator('[data-testid=mode-fine]').click();
  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();

  const banner = page.locator('.error-banner');
  await expect(banner).toBeVisible({ timeout: 60_000 });
  await expect(banner).toContainText('精细模式的本机纹理模型加载失败');
  await expect(page.locator('.thumb-card').nth(0)).toHaveAttribute('data-status', 'failed');
  await expect(banner.getByRole('button', { name: '重试', exact: true })).toBeVisible();
  await expect(banner.getByRole('button', { name: '改用快速模式', exact: true })).toBeVisible();

  await banner.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.result-facts')).toContainText('精细模式');
  await expect(page.locator('.thumb-card').nth(0)).toHaveAttribute('data-status', 'done');
  expect(modelRequests).toBeGreaterThanOrEqual(2);
});

test('after fine model load failure, manual selection and fast mode still work', async ({ page }) => {
  await page.route('**/models/migan.onnx', async (route) => {
    await route.abort('failed');
  });
  await page.goto('/');
  await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);
  await page.locator('[data-testid=mode-fine]').click();
  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.error-banner')).toBeVisible({ timeout: 60_000 });

  await page.locator('.error-banner').getByRole('button', { name: '改用快速模式', exact: true }).click();
  await expect(page.locator('.mode-dot')).toHaveText('快速模式');
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await chooseTool(page, '框选');
  await drawRectOnImage(page, 690, 558, 890, 592, 900, 600);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.result-facts')).toContainText('快速模式');
  await expect(page.locator('.result-facts')).toContainText('选区外 0 像素改动');
});

