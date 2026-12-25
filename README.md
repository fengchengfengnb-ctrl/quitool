# 去水印tool · V1

一个中文图片去水印网站：**免费、无需登录、无广告，图片只在浏览器本机处理**。
自动识别疑似水印，手动框选/画笔修正，快速或精细修复，原尺寸下载或批量打包 ZIP。

![桌面端精细模式对比](docs/evidence/desktop-compare-fine.png)

> 当前状态：核心功能已完成，桌面 Chrome 与 Chromium 移动视口/触控模拟已通过自动化验收。
> 真实 iPhone Safari / Android 真机未在本机实测，范围与限制见
> [测试报告](docs/TEST_REPORT.md)。[在线使用](https://fengchengfengnb-ctrl.github.io/quitool/)。

## 功能

- **本地优先**：解码、识别、选区、修复、编码与打包都在浏览器内完成；没有上传接口、账号、统计、广告或付费入口。
- **自动标记**：本地 YOLO26 模型检查四个放大的角落区域，给出矩形候选；可逐个移除、清空、手动补选。模型只作为辅助，**不会默认擦除整个角落**。
- **手动编辑**：框选、画笔（4–120 px）、撤销、清空选区、多次叠加选区、缩放 100%–1200%、移动视图、鼠标滚轮缩放。
- **两种实际不同的修复**
  - **快速模式**：由粗到细的局部调和扩散，适合纯色、渐变与简单背景，轻量、桌面单张修复通常低于 0.1 秒。
  - **精细模式**：本机 ONNX Runtime WASM 运行 MI-GAN，用单张图片周围的上下文重建纹理，适合石板路、地面反光等复杂背景。自动选区会尝试提取明暗笔画并柔化边缘，手动选区按指定范围处理。[新版样图](docs/evidence/fine-v1-optimized.png)。
- **只改选区**：原图是只读输入；修复只在选区像素内合回。结果记录`选区外 0 像素改动`，并在测试中逐像素验证。
- **透明 PNG**：RGB 与 alpha 一同重建；透明区域保持透明。转 JPG 时可选择底色（默认白色）并预览；JPG 质量可调。
- **单图导出**：支持保留原格式、强制 JPG、强制 PNG；默认保留原文件名与原始像素尺寸；导出前逐像素检查尺寸与选区外差异。
- **批量复用**：把当前选区按各自宽高比例映射到已勾选或全部其他图片；默认跳过已有手动选区的目标，可明确勾选覆盖；整个批量应用可一次撤销；各图随后独立修改，不联动。
- **批量处理与 ZIP**：缩略图横向队列、状态（待确认/待处理/处理中/已完成/失败）、逐张预览、单图微调、失败重试、取消剩余任务；桌面最多 2 个 Worker 并发，手机/低配设备串行；ZIP 内重名自动编号。
- **模型失败降级**：自动识别失败时仍可手动选区和快速修复；精细模型加载失败时给出原因，可重试或改用快速模式。
- **导入方式**：文件选择、拖拽、剪贴板粘贴（桌面）、手机相册/文件选择；支持静态 JPG、JPEG、PNG；拒绝 GIF/WebP/APNG 等非静态格式。
- **Apple 风格界面**：浅灰背景、白色卡片、蓝色主按钮、系统字体、充足留白；小屏工具栏移到画布下方，避免水平溢出，单指绘制与双指缩放分离。

## 快速跑起来

要求：Node.js 22+、pnpm 10/11（或 npm），建议最新版 Chrome / Edge / Safari。
图像模型、WASM 运行时和测试样图都已保存在仓库中，安装依赖后**断网也能运行和测试**。

```bash
pnpm install
pnpm build
pnpm preview          # http://127.0.0.1:4173
```

开发模式：

```bash
pnpm dev              # http://127.0.0.1:5173
```

本项目通过 gh-pages 分支根目录发布。更新时运行 pnpm build，核验 dist/ 后将其内容同步至 gh-pages 分支。

## 验证

```bash
pnpm typecheck
pnpm test             # Vitest：选区坐标、快速修复、模型预处理、导出命名等 19 个单元测试
pnpm test:e2e         # Playwright：14 个真实 Chrome 浏览器测试
```

浏览器测试需要：

1. 先执行 `pnpm build`（`test:e2e` 的 `webServer` 使用 `vite preview`）；
2. 本机有 Google Chrome。Playwright 配置使用 `channel: 'chrome'`；
3. 首次运行前可在网络可用时执行 `npx playwright install chromium` 并自行把
   `playwright.config.ts` 的 `channel` 改掉。

当前实测摘要（详见 [测试报告](docs/TEST_REPORT.md)）：

| 项目 | 结果 |
| --- | --- |
| 单元测试 | 4 个文件 / 19 项通过 |
| 浏览器 E2E | 14 项通过（桌面 1440×1100、移动 390×844 DPR2 触控视口） |
| 自动检测样图 | 7/8 含水印样图给出候选（透明 PNG 样图需手动）；5/5 无水印/招牌/字幕/站名负样本无误报 |
| 20 张混合尺寸批处理 | 20/20 成功，ZIP 20 张，重名编号正确，观察到的最大并发 = 2 |
| 选区外像素 | 快速、精细模式对比测试均为 0 像素改动（编码前） |
| 快速 vs 精细 | 同一张石板路样图、同一选区输出不同；精细模式保留的局部细节明显更多（见下） |

同一石板路样图的修复质量证据（放大查看 `docs/evidence/quality-comparison.jpg`）：

![石板路快速与精细模式对比](docs/evidence/quality-comparison.jpg)

- 快速模式：局部纹理几乎被抹平（Laplacian 细节能量约为干净参考的 1%），适合纯色/渐变。
- 精细模式：恢复部分石粒纹理（约 51%），但被完全遮挡的内容只能推测，不保证真实。
- **重要提醒**：快速模式是整个矩形选区取平均，在大面积高纹理上会形成明显模糊块。请尽量贴合水印边缘用画笔补选，或在复杂纹理上选精细模式并缩小选区。
- 自动识别为辅助：暗色水印和 EXIF 竖图候选没有完全覆盖水印边缘；需要在蓝色选区上检查，用画笔补漏或清空后手动框选。具体逐张数据见测试报告。

## 隐私与网络

- 应用没有 `fetch`/XHR 上传图片的逻辑；网络请求只获取**本站**的 HTML/CSS/JS、WASM 与 `.onnx` 静态模型文件。
- 页面加载本身**不加载任何模型**；首次导入触发检测模型，首次用精细模式才加载 MI-GAN。
- 没有第三方字体、统计脚本、CDN、登录或远程推理服务。
- 页面有生产 CSP（`script-src 'self' 'wasm-unsafe-eval'`、`connect-src 'self' blob:` 等），只允许同源资源与必要时本地生成的 blob URL。
- 不写入 localStorage / IndexedDB；关闭或刷新后队列、选区和结果不保留。模型文件由浏览器 HTTP 缓存自行复用。
- 静态资源体积（未压缩）：检测模型约 9.8 MB、MI-GAN 约 29.5 MB、ONNX Runtime WASM 约 14.8 MB。构建产物还包含 Vite 自动生成的同内容哈希 WASM（仅占仓库体积，运行时使用的是 `/ort/` 文件）。首次检测需要下载检测器与运行时；精细模式首次还需要下载 29.5 MB 模型。

## 架构与目录

```
src/
  App.tsx                     页面与四个主卡片
  components/                 编辑器、模式、队列、导出、对话框、提示
  hooks/useWorkspace.ts       队列、历史、异步任务、Worker、导出状态
  lib/
    detection.ts              角裁剪、预处理/后处理、NMS、坐标映射
    fastInpaint.ts            局部调和扩散（RGBA，含 alpha）
    miganInpaint.ts           MI-GAN 局部 tile、输入/输出、alpha、回填
    selections.ts             形状 → 原图坐标栅格化、相对映射、撤销快照
    image.ts                  文件校验、解码、缩放、PNG/JPG 编码
    export.ts                 命名规则、重名编号、ZIP、导出统计
  workers/
    detector.worker.ts        常驻检测 Worker
    repair.worker.ts          每任务一个修复 Worker（fast/fine）
    ortRuntime.ts             本机 ONNX Runtime/WASM 加载
public/
  models/                     固定版本的 .onnx 模型（含 SHA-256 记录）
  ort/                        固定版本 ONNX Runtime WASM 文件
  licenses/                   第三方许可与模型说明
scripts/generate_fixtures.py  从 CC0 原图重建全部测试样图
tests/                        Vitest + Playwright；fixtures/source 为 CC0 原图
docs/                         测试报告、截图与证据
```

### 自动识别

检测器为 `ayan4m1/Watermark-Detection-YOLO26-ONNX`（AGPL-3.0），输入 640×640，
输出 `[1,300,6] = [x1,y1,x2,y2,score,class]`。把待检测图缩到最长边 1280 后取
四个 50%×32% 的角裁剪，分别缩放成 640×640 letterbox；置信度阈值 0.25，NMS 阈值
0.4，最终映射回原图并加少量安全边距。没有候选时明确提示手动框选，不会默认擦除整个角落。

### 修复

- 快速：在选区 bbox 的 ROI 上建立图像/掩码金字塔，粗层调和解，细层双线性初始化后局部
  Jacobi 松弛，只把掩码内 RGBA 写回；确定、单线程、无网络。
- 精细：把选区 bbox 扩大 32px 成方形 tile，缩放到 512×512，MI-GAN 输出 uint8 RGB；
  在选区 mask 内用双线性采样回原图；alpha 用快速模式的局部调和解重建。每个修复 worker
  推一个 PNG（无损）作为结果，所以 PNG 导出可以直接复用，JPG 再在本机编码。
- 每次更改选区或修复模式都会作废/撤销已有结果；异步结果回来时会核对选区版本与模式，
  不匹配就丢弃。

## 已知限制

- **未真实手机/Safari 实测**：只在 macOS headless Chrome 159（桌面与 390×844 触控模拟）
  上跑过完整 E2E。WebKit、iOS Safari、Android Chrome 真机仍需上线前补测。
- **模型许可**：自动检测模型为 AGPL-3.0，因此本项目整体按 **AGPL-3.0-only** 发布。
  如要闭源商用，请移除/替换检测模型并重新评估许可；其他组件许可见
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
- **自动识别**不是语义理解：在实测样本上 7/8 检测到候选，但透明 PNG 样图需要手动；
  暗色水印和 EXIF 竖图候选会漏掉少数字形边缘。真实照片中的招牌/文字仍可能误报，
  处理前必须确认。候选是**完整矩形**，不是只选像素；可点击“候选 N ×”移除或清空后手动画。
- **批量相对映射**只保证形状/位置按比例缩放，不保证对齐固定像素尺寸、不同裁切或不同
  字体大小的水印。应用后先看缩略图选区叠加层，逐张修正。画笔按 X/Y 比例的平均值缩放半径。
- **精细模式是猜测补全**：被完全遮挡的人脸、物体或文字不会被真正恢复。大选区、低内存
  手机可能很慢或失败（会说明原因，可重试/改用快速模式）。
- **像素尺寸上限**：单张不超过约 6400 万像素、100 MB；仅静态 JPG/JPEG/PNG；拒绝动图。
  不处理 HEIC/WebP/GIF，iPhone 相册可选“兼容性最佳”导出 JPG。
- **无持久化**：刷新即清空队列与结果；不提供云历史或跨设备打开。
- **格式转换有损**：默认保留原格式时 JPG 仍会重新编码；只有编码前像素比较才保证
  “选区外零差异”。像素测试在浏览器内比较原图与无损 PNG 结果；JPG 额外压缩不在该保证内。
- **性能数字不是 SLA**：实测时间是在带 M 系列芯片的 macOS headless Chrome 上；手机、
  Safari 和低内存设备可能慢一个量级。自动检测候选矩形可能略大；小心缩小选区可显著
  改善修复观感（尤其是快速模式）。

## 许可

本项目源码以 **AGPL-3.0-only** 发布（见 [`LICENSE`](LICENSE)）；第三方组件与模型许可见
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 与 `public/licenses/`。

