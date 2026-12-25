# 测试样图说明

`source/` 中的原始照片来自 Wikimedia Commons，均为 **CC0 / Public Domain
Dedication**。它们只作为本地测试素材，不包含任何水印；`*.jpg` 测试样图上的
“© …” 图标与文字由 [`scripts/generate_fixtures.py`](../../scripts/generate_fixtures.py)
在本机绘制，用于评估识别、修复、导出与批处理流程，与原作者无关。

| 本地文件 | Wikimedia Commons 文件 | 作者 | 许可 |
| --- | --- | --- | --- |
| `source/pavement.jpg` | [Stone bricks for pavement (2).jpg](https://commons.wikimedia.org/wiki/File:Stone_bricks_for_pavement_(2).jpg) | Fumikas Sagisavas | CC0 |
| `source/coffee-shop.jpg` | [Green New York coffee shop entrance (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Green_New_York_coffee_shop_entrance_(Unsplash).jpg) | christian koch (`xt1an`) | CC0 |
| `source/street.jpg` | [7th Avenue in Ybor City, Tampa, Florida, on 16 January 2025.jpg](https://commons.wikimedia.org/wiki/File:7th_Avenue_in_Ybor_City,_Tampa,_Florida,_on_16_January_2025.jpg) | MatthewHoobin | CC0 |

下载的是 Wikimedia 提供的 1280px 缩略图；原页面可查看完整分辨率与许可信息。
测试合成样图包括：

- 5 种真实场景/纹理上叠加浅色或深色半透明“图标 + 文字”水印；
- `coffee-shop-clean.jpg`、`street-clean.jpg`、`pavement-clean.jpg`：带真实招牌、
  店名、街号、建筑纹理的无水印负样本；
- `subtitle-clean.jpg`：底部居中的中文字幕负样本；
- `station-sign.jpg`：左上角中文站名牌负样本；
- `transparent-fixture.png`：透明 PNG 水印与底色/透明度测试样本；
- `exif-oriented.jpg`：EXIF Orientation=6，显示方向应为 360×540；
- `batch/`：20 张不同分辨率/宽高比的批量样图，以及两张同一文件名、不同内容的
  图片，用于验证相对映射、逐张微调与 ZIP 重名编号。

`fixtures.json` 记录了各图片尺寸、来源与合成水印的矩形坐标。`scripts/generate_fixtures.py`
使用本机 macOS 附带字体（Arial Bold / Hiragino Sans GB）。测试图中不含任何真实
个人信息或受版权保护的额外水印素材。

