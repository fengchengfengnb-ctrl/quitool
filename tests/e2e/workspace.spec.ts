import { expect, test } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { unzipSync } from 'fflate';
import {
  chooseTool,
  compareResultToOriginal,
  drawRectOnImage,
  drawStrokeOnImage,
  fixture,
  fixtureMetadata,
  getOverlayBounds,
  importViaInput,
  parseSeconds,
  selectThumb,
  setRangeValue,
  trackPageErrors,
  waitForAllDetections,
  waitForCardCount,
  waitForCurrentDetection,
} from './helpers';

const meta = fixtureMetadata();

test('single image: automatic mark → fast repair → comparison → JPG/PNG download, all local', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  const requests: Array<{ url: string; method: string }> = [];
  page.on('request', (request) => requests.push({ url: request.url(), method: request.method() }));

  await page.goto('/');
  await expect(page).toHaveTitle(/去水印tool/);
  await expect(page.locator('h1')).toContainText('图片水印');
  await expect(page.locator('[data-testid=choose-images]')).toBeVisible();

  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('[data-testid=choose-images]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(fixture('gradient-watermark-light.jpg'));

  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);
  await expect(page.locator('.detection-row')).toContainText('已标出 1 处疑似水印');
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  const bounds = await getOverlayBounds(page);

  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.result-facts')).toContainText('快速模式');
  await expect(page.locator('.result-facts')).toContainText('选区外 0 像素改动');
  await expect(page.locator('.compare-label')).toHaveText(['原图', '修复结果']);

  const pixels = await compareResultToOriginal(page, bounds);
  expect(pixels.width).toBe(900);
  expect(pixels.height).toBe(600);
  expect(pixels.changedOutside).toBe(0);
  expect(pixels.changedInside).toBeGreaterThan(0);

  const originalDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const originalDownload = await originalDownloadPromise;
  expect(originalDownload.suggestedFilename()).toBe('gradient-watermark-light.jpg');
  const jpgPath = testInfo.outputPath('fast-result.jpg');
  await originalDownload.saveAs(jpgPath);
  const jpg = jpeg.decode(await readFile(jpgPath), { useTArray: true, formatAsRGBA: true });
  expect(jpg.width).toBe(900);
  expect(jpg.height).toBe(600);

  await page.locator('[data-testid=format-png]').click();
  const pngDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const pngDownload = await pngDownloadPromise;
  expect(pngDownload.suggestedFilename()).toBe('gradient-watermark-light.png');
  const pngPath = testInfo.outputPath('fast-result.png');
  await pngDownload.saveAs(pngPath);
  const png = PNG.sync.read(await readFile(pngPath));
  expect(png.width).toBe(900);
  expect(png.height).toBe(600);

  const httpRequests = requests.filter((request) => /^https?:/.test(request.url));
  const origin = new URL(page.url()).origin;
  expect(httpRequests.length).toBeGreaterThan(0);
  expect(httpRequests.every((request) => new URL(request.url).origin === origin)).toBe(true);
  expect(httpRequests.every((request) => request.method === 'GET')).toBe(true);
  expect(httpRequests.some((request) => request.url.endsWith('/models/watermark-detector-yolo26.onnx'))).toBe(true);
  expect(httpRequests.some((request) => request.url.endsWith('/models/migan.onnx'))).toBe(false);
  expect(errors).toEqual([]);
});

test('editing tools: rectangle, brush size, undo, zoom and pan remain aligned', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');
  await importViaInput(page, [fixture('gradient-watermark-light.jpg')]);
  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);

  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await expect(page.locator('.selection-counter')).toContainText('尚未选择');

  await drawRectOnImage(page, 90, 70, 260, 190, 900, 600);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.selection-counter')).toContainText('尚未选择');

  await drawRectOnImage(page, 90, 70, 260, 190, 900, 600);
  await chooseTool(page, '画笔');
  await setRangeValue(page, '.brush-size input[type=range]', '60');
  await expect(page.locator('.brush-size-value')).toHaveText('60px');
  await drawStrokeOnImage(page, [380, 270], [560, 320], 900, 600);
  await expect(page.locator('.selection-counter')).toContainText('2 个选区');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');

  const stageBefore = await page.locator('.image-stage').boundingBox();
  if (!stageBefore) throw new Error('Stage missing before zoom');
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect(page.locator('.zoom-readout')).toHaveText('130%');
  const stageZoomed = await page.locator('.image-stage').boundingBox();
  if (!stageZoomed) throw new Error('Stage missing after zoom');
  expect(stageZoomed.width).toBeGreaterThan(stageBefore.width);

  await chooseTool(page, '移动');
  const viewport = await page.locator('[data-testid=editor-viewport]').boundingBox();
  if (!viewport) throw new Error('Viewport missing');
  const centerX = viewport.x + viewport.width / 2;
  const centerY = viewport.y + viewport.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 64, centerY, { steps: 5 });
  await page.mouse.up();
  const stagePanned = await page.locator('.image-stage').boundingBox();
  if (!stagePanned) throw new Error('Stage missing after pan');
  expect(stagePanned.x - stageZoomed.x).toBeGreaterThan(45);
  expect(stagePanned.x - stageZoomed.x).toBeLessThan(85);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');

  await page.getByRole('button', { name: '适合屏幕', exact: true }).click();
  await expect(page.locator('.zoom-readout')).toHaveText('100%');
  const stageFitted = await page.locator('.image-stage').boundingBox();
  if (!stageFitted) throw new Error('Stage missing after fit');
  expect(Math.abs(stageFitted.x - stageBefore.x)).toBeLessThan(2);
  expect(errors).toEqual([]);
});

test('fine AI and fast modes produce distinct local results; changing mode invalidates the old result', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await page.goto('/');
  await importViaInput(page, [fixture('pavement-watermark-light.jpg')]);
  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  const bounds = await getOverlayBounds(page);

  await page.locator('[data-testid=mode-fine]').click();
  await expect(page.locator('.mode-dot')).toHaveText('精细模式');
  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 60_000 });
  const fineFacts = await page.locator('.result-facts').innerText();
  expect(fineFacts).toContain('精细模式');
  expect(fineFacts).toContain('选区外 0 像素改动');
  expect(parseSeconds(fineFacts)).toBeGreaterThan(0);
  const fine = await compareResultToOriginal(page, bounds);
  expect(fine.width).toBe(1280);
  expect(fine.height).toBe(960);
  expect(fine.changedOutside).toBe(0);
  expect(fine.changedInside).toBeGreaterThan(0);
  expect(requests.some((url) => url.endsWith('/models/migan.onnx'))).toBe(true);

  await page.locator('[data-testid=format-png]').click();
  const fineDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const fineDownload = await fineDownloadPromise;
  const finePath = testInfo.outputPath('fine.png');
  await fineDownload.saveAs(finePath);
  const finePng = PNG.sync.read(await readFile(finePath));
  expect(finePng.width).toBe(1280);
  expect(finePng.height).toBe(960);

  await page.getByRole('button', { name: '返回修改', exact: true }).click();
  await expect(page.locator('.stage-result')).toHaveCount(0);
  await page.locator('[data-testid=mode-fast]').click();
  await expect(page.locator('.mode-dot')).toHaveText('快速模式');
  await expect(page.locator('.stage-result')).toHaveCount(0);
  await expect(page.locator('[data-testid=download-current]')).toBeDisabled();
  await expect(page.locator('.summary-stat.success strong')).toHaveText('0');

  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 30_000 });
  const fastFacts = await page.locator('.result-facts').innerText();
  expect(fastFacts).toContain('快速模式');
  expect(fastFacts).toContain('选区外 0 像素改动');
  const fast = await compareResultToOriginal(page, bounds);
  expect(fast.changedOutside).toBe(0);
  expect(fast.changedInside).toBeGreaterThan(0);
  expect(fast.hash).not.toBe(fine.hash);
  expect(fast.sumAbsInside).not.toBe(fine.sumAbsInside);
  console.log(`fine ${fineFacts}; hash=${fine.hash}; fast ${fastFacts}; hash=${fast.hash}`);
  expect(errors).toEqual([]);
});

test('batch reuse skips manual targets by default, can overwrite, and undoes all targets together', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const names = ['batch-04.jpg', 'batch-05.jpg', 'batch-06.jpg'];
  await page.goto('/');
  await importViaInput(page, names.map((name) => fixture(`batch/${name}`)));
  await waitForAllDetections(page, 3);
  const dimensions = names.map((name) => {
    const entry = meta[`batch/${name}`] as { width: number; height: number };
    return entry;
  });

  await selectThumb(page, 0);
  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await drawRectOnImage(page, 35, 35, 135, 135, dimensions[0].width, dimensions[0].height);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');

  await selectThumb(page, 1);
  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await drawRectOnImage(page, 25, 25, 105, 105, dimensions[1].width, dimensions[1].height);
  await drawRectOnImage(page, 170, 45, 260, 125, dimensions[1].width, dimensions[1].height);
  await expect(page.locator('.selection-counter')).toContainText('2 个选区');

  await selectThumb(page, 2);
  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await drawRectOnImage(page, 18, 18, 96, 96, dimensions[2].width, dimensions[2].height);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  const targetTwoBefore = await getOverlayBounds(page);

  await selectThumb(page, 0);
  await page.locator('[data-testid=open-apply]').click();
  await expect(page.locator('[data-testid=apply-dialog]')).toBeVisible();
  await expect(page.locator('.dialog-callout strong')).toContainText('将应用到 0 张，跳过 2 张已有手动选区');
  await expect(page.getByRole('button', { name: /应用选区/ })).toBeDisabled();

  await page.locator('.overwrite-row').click();
  await expect(page.locator('.dialog-callout strong')).toContainText('将应用到 2 张');
  await page.getByRole('button', { name: /应用选区/ }).click();
  await expect(page.locator('[data-testid=apply-dialog]')).toHaveCount(0);

  await selectThumb(page, 1);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.thumb-card').nth(1)).toHaveAttribute('data-selection-count', '2');
  await expect(page.locator('.selection-counter')).toContainText('2 个选区');

  await selectThumb(page, 2);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  const targetTwoAfterUndo = await getOverlayBounds(page);
  for (const key of ['x0', 'y0', 'x1', 'y1'] as const) {
    expect(Math.abs(targetTwoAfterUndo[key] - targetTwoBefore[key])).toBeLessThan(0.01);
  }
  expect(errors).toEqual([]);
});

test('20 mixed-size images: reuse preview, per-image tweak, limited concurrency, retry state, numbered ZIP', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  const errors = trackPageErrors(page);
  const files = [
    ...Array.from({ length: 18 }, (_, index) => fixture(`batch/batch-${String(index + 1).padStart(2, '0')}.jpg`)),
    fixture('batch/same-name-a/同名图片.jpg'),
    fixture('batch/same-name-b/同名图片.jpg'),
  ];
  await page.goto('/');
  await importViaInput(page, files);
  await waitForAllDetections(page, 20, 180_000);

  await selectThumb(page, 0);
  const clear = page.getByRole('button', { name: '清空选区', exact: true });
  if (Number(await page.locator('.thumb-card').nth(0).getAttribute('data-selection-count')) > 0) {
    await clear.click();
  }
  await drawRectOnImage(page, 325, 372, 557, 417, 560, 420);
  await expect(page.locator('.thumb-card').nth(0)).toHaveAttribute('data-selection-count', '1');

  for (let index = 1; index < 20; index += 1) {
    await selectThumb(page, index);
    const count = Number(await page.locator('.thumb-card').nth(index).getAttribute('data-selection-count'));
    if (count > 0) await clear.click();
    await expect(page.locator('.thumb-card').nth(index)).toHaveAttribute('data-selection-count', '0');
  }
  await selectThumb(page, 0);
  await expect(page.locator('.thumb-selection')).toHaveCount(1);

  await page.locator('[data-testid=open-apply]').click();
  await page.locator('.choice-card').nth(1).click();
  await expect(page.locator('.dialog-callout strong')).toContainText('将应用到 19 张');
  await page.getByRole('button', { name: /应用选区/ }).click();
  await expect(page.locator('.thumb-selection')).toHaveCount(20);

  // Undo the whole batch reuse in one step.
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.thumb-selection')).toHaveCount(1);
  await expect(page.locator('.thumb-card').nth(1)).toHaveAttribute('data-selection-count', '0');

  // Apply again, then tweak just one target and verify no other target follows.
  await page.locator('[data-testid=open-apply]').click();
  await page.locator('.choice-card').nth(1).click();
  await page.getByRole('button', { name: /应用选区/ }).click();
  await expect(page.locator('.thumb-selection')).toHaveCount(20);
  await selectThumb(page, 1);
  await chooseTool(page, '画笔');
  await drawStrokeOnImage(page, [342, 300], [420, 315], 480, 320);
  await expect(page.locator('.thumb-card').nth(1)).toHaveAttribute('data-selection-count', '2');
  await selectThumb(page, 2);
  await expect(page.locator('.thumb-card').nth(2)).toHaveAttribute('data-selection-count', '1');

  await page.evaluate(() => {
    const holder = window as unknown as { __maxProcessing?: number; __processingObserver?: MutationObserver };
    holder.__maxProcessing = 0;
    holder.__processingObserver = new MutationObserver(() => {
      const count = document.querySelectorAll('.status-pill.processing').length;
      if (count > (holder.__maxProcessing ?? 0)) holder.__maxProcessing = count;
    });
    holder.__processingObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });

  const batchStart = Date.now();
  await page.locator('[data-testid=batch-process]').click();
  await page.waitForSelector('.batch-progress.completed', { timeout: 180_000 });
  const batchMs = Date.now() - batchStart;
  const maxProcessing = await page.evaluate(() => {
    const holder = window as unknown as { __maxProcessing?: number; __processingObserver?: MutationObserver };
    holder.__processingObserver?.disconnect();
    return holder.__maxProcessing ?? 0;
  });
  expect(maxProcessing).toBeGreaterThan(0);
  expect(maxProcessing).toBeLessThanOrEqual(2);
  console.log(`batch of 20 finished in ${batchMs} ms; max observed processing=${maxProcessing}`);
  await expect(page.locator('.status-pill.done')).toHaveCount(20);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await expect(page.locator('.summary-stat.success strong')).toHaveText('20');

  await page.locator('[data-testid=open-export]').click();
  await expect(page.locator('[data-testid=export-dialog]')).toBeVisible();
  await expect(page.locator('.export-dialog-stats')).toContainText('成功 · 将写入 ZIP');
  const zipDownloadPromise = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid=confirm-export]').click();
  const zipDownload = await zipDownloadPromise;
  const zipPath = testInfo.outputPath('batch-20.zip');
  await zipDownload.saveAs(zipPath);
  const archive = unzipSync(new Uint8Array(await readFile(zipPath)));
  const names = Object.keys(archive);
  expect(names).toHaveLength(20);
  expect(names).toContain('同名图片.jpg');
  expect(names).toContain('同名图片 (2).jpg');
  for (const name of names) {
    let key: string;
    if (name.startsWith('batch-')) key = `batch/${name}`;
    else if (name === '同名图片.jpg') key = 'batch/same-name-a/同名图片.jpg';
    else if (name === '同名图片 (2).jpg') key = 'batch/same-name-b/同名图片.jpg';
    else throw new Error(`Unexpected ZIP entry: ${name}`);
    const expected = meta[key] as { width: number; height: number };
    const decoded = jpeg.decode(archive[name], { useTArray: true, formatAsRGBA: true });
    expect([name, decoded.width, decoded.height]).toEqual([name, expected.width, expected.height]);
  }
  expect(errors).toEqual([]);
});

test('transparent PNG: old watermark opacity is removed, PNG stays transparent, JPG uses chosen background and quality', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  await page.goto('/');
  await importViaInput(page, [fixture('transparent-fixture.png')]);
  await waitForCardCount(page, 1);
  await waitForCurrentDetection(page);
  if (Number(await page.locator('.thumb-card').nth(0).getAttribute('data-selection-count')) > 0) {
    await page.getByRole('button', { name: '清空选区', exact: true }).click();
  }
  // The model intentionally has low confidence on this transparent sample;
  // draw the known watermark region by hand.
  await drawRectOnImage(page, 290, 275, 473, 310, 480, 320);
  await expect(page.locator('.selection-counter')).toContainText('1 个选区');
  await page.getByRole('button', { name: '处理当前图片', exact: true }).click();
  await expect(page.locator('.stage-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.result-facts')).toContainText('选区外 0 像素改动');

  const pngDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const pngDownload = await pngDownloadPromise;
  expect(pngDownload.suggestedFilename()).toBe('transparent-fixture.png');
  const pngPath = testInfo.outputPath('transparent-result.png');
  await pngDownload.saveAs(pngPath);
  const png = PNG.sync.read(await readFile(pngPath));
  expect(png.width).toBe(480);
  expect(png.height).toBe(320);
  expect(png.data[3]).toBe(0);
  expect(png.data[(100 * png.width + 80) * 4 + 3]).toBe(255);
  // The old semi-transparent glyphs are gone: alpha is zero in the hole.
  expect(png.data[(295 * png.width + 330) * 4 + 3]).toBe(0);
  expect(png.data[(292 * png.width + 450) * 4 + 3]).toBe(0);

  await page.getByRole('button', { name: '返回修改', exact: true }).click();
  await page.locator('[data-testid=format-jpg]').click();
  await setRangeValue(page, 'input[type=color]', '#ff0000');
  await setRangeValue(page, '#jpg-quality', '60');
  await expect(page.locator('.quality-value')).toHaveText('60%');

  const jpg60Promise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const jpg60Download = await jpg60Promise;
  expect(jpg60Download.suggestedFilename()).toBe('transparent-fixture.jpg');
  const jpg60Path = testInfo.outputPath('transparent-q60.jpg');
  await jpg60Download.saveAs(jpg60Path);
  const jpeg60 = jpeg.decode(await readFile(jpg60Path), { useTArray: true, formatAsRGBA: true });
  expect(jpeg60.width).toBe(480);
  expect(jpeg60.height).toBe(320);
  const background = (y: number, x: number) => {
    const index = (y * jpeg60.width + x) * 4;
    return [jpeg60.data[index], jpeg60.data[index + 1], jpeg60.data[index + 2]];
  };
  const corner = background(2, 2);
  expect(corner[0]).toBeGreaterThan(235);
  expect(corner[1]).toBeLessThan(20);
  expect(corner[2]).toBeLessThan(20);
  const content = background(100, 80);
  expect(content[2]).toBeGreaterThan(content[0]);

  await setRangeValue(page, '#jpg-quality', '100');
  const jpg100Promise = page.waitForEvent('download');
  await page.locator('[data-testid=download-current]').click();
  const jpg100Download = await jpg100Promise;
  const jpg100Path = testInfo.outputPath('transparent-q100.jpg');
  await jpg100Download.saveAs(jpg100Path);
  expect((await stat(jpg100Path)).size).toBeGreaterThan((await stat(jpg60Path)).size);
  expect(errors).toEqual([]);
});
