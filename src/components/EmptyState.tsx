import {
  ImagePlus,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Zap,
} from 'lucide-react';

interface EmptyStateProps {
  importingCount: number;
  onChoose: () => void;
}

export function EmptyState({ importingCount, onChoose }: EmptyStateProps) {
  return (
    <main className="empty-state">
      <div className="hero-copy">
        <div className="hero-eyebrow">
          <span className="eyebrow-dot" />
          浏览器本地处理
          <span className="eyebrow-divider">·</span>
          免费
          <span className="eyebrow-divider">·</span>
          无需登录
        </div>
        <h1>
          图片水印，
          <br />
          <span>轻轻抹去。</span>
        </h1>
        <p className="hero-lede">
          框选或涂抹，让画面回到干净的样子。识别、修复和导出，都只在你自己的浏览器里完成。
        </p>
      </div>

      <div className="upload-zone">
        <div className="upload-art" aria-hidden="true">
          <div className="upload-art-glow" />
          <span className="upload-art-main">
            <ImagePlus size={40} strokeWidth={1.6} />
          </span>
          <span className="upload-art-sparkle one">
            <Sparkles size={18} />
          </span>
          <span className="upload-art-sparkle two">
            <Sparkles size={13} />
          </span>
        </div>
        <h2>拖放、粘贴，或选择图片</h2>
        <p className="upload-supported">支持静态 JPG、JPEG、PNG · 可一次选择多张</p>
        <button
          type="button"
          className="button primary large upload-button"
          onClick={onChoose}
          disabled={importingCount > 0}
          data-testid="choose-images"
        >
          {importingCount > 0 ? (
            <LoaderCircle size={19} className="spin" />
          ) : (
            <UploadCloud size={19} />
          )}
          {importingCount > 0 ? `正在读取 ${importingCount} 张…` : '选择图片'}
        </button>
        <div className="upload-hint desktop-only">
          也可以把图片直接拖到这里，或按 <kbd>⌘V</kbd> / <kbd>Ctrl V</kbd> 粘贴
        </div>
        <div className="upload-hint mobile-only">可从相册或文件中选择，图片仅在本机处理</div>
      </div>

      <div className="feature-strip">
        <div className="feature-item">
          <span className="feature-icon">
            <LockKeyhole size={19} />
          </span>
          <div>
            <strong>图片不上传</strong>
            <span>所有处理都停留在当前浏览器</span>
          </div>
        </div>
        <div className="feature-item">
          <span className="feature-icon">
            <ShieldCheck size={19} />
          </span>
          <div>
            <strong>免费，无次数限制</strong>
            <span>无需注册、登录，也没有广告</span>
          </div>
        </div>
        <div className="feature-item">
          <span className="feature-icon">
            <Layers3 size={19} />
          </span>
          <div>
            <strong>单张与批量</strong>
            <span>一次复用选区，逐张修复并打包下载</span>
          </div>
        </div>
      </div>

      <div className="hero-modes">
        <span>
          <Zap size={15} fill="currentColor" />
          快速 · 纯色与渐变
        </span>
        <span>
          <Sparkles size={15} />
          精细 · 复杂纹理
        </span>
        <span>全部在本机 · 首次按需加载模型</span>
      </div>
      <p className="hero-footnote">
        自动识别和精细修复会按需加载本站的静态模型文件（约 10 MB / 30 MB），不会连接第三方服务，也不会发送你的图片。
      </p>
    </main>
  );
}

