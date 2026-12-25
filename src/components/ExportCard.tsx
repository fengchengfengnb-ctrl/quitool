import {
  Archive,
  CheckCircle2,
  CircleAlert,
  Download,
  Info,
  LoaderCircle,
  LockKeyhole,
  MinusCircle,
} from 'lucide-react';
import type { ExportSettings, ImageItem } from '../types';
import type { ExportSummary } from '../lib/export';

interface ExportCardProps {
  settings: ExportSettings;
  summary: ExportSummary;
  items: ImageItem[];
  isBatchRunning: boolean;
  isExportingSingle: boolean;
  canDownloadCurrent: boolean;
  onChangeSettings: (updater: (previous: ExportSettings) => ExportSettings) => void;
  onDownloadCurrent: () => void;
  onOpenExport: () => void;
}

export function ExportCard({
  settings,
  summary,
  items,
  isBatchRunning,
  isExportingSingle,
  canDownloadCurrent,
  onChangeSettings,
  onDownloadCurrent,
  onOpenExport,
}: ExportCardProps) {
  const hasJpegOutput =
    settings.format === 'jpg' ||
    (settings.format === 'original' && items.some((item) => item.format === 'jpeg'));
  const backgroundRelevant = settings.format === 'jpg';

  return (
    <section className="export-card card" aria-labelledby="export-card-title">
      <div className="section-head compact">
        <div>
          <h3 id="export-card-title">导出</h3>
          <p>原尺寸输出，下载由浏览器完成。</p>
        </div>
        <span className="mini-badge">
          <LockKeyhole size={12} />
          本机
        </span>
      </div>

      <div className="format-row">
        <span className="field-label">格式</span>
        <div className="segmented format-segmented" role="group" aria-label="导出格式">
          {(
            [
              ['original', '原始格式'],
              ['jpg', 'JPG'],
              ['png', 'PNG'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={settings.format === value ? 'active' : ''}
              aria-pressed={settings.format === value}
              onClick={() => onChangeSettings((previous) => ({ ...previous, format: value }))}
              disabled={isBatchRunning}
              data-testid={`format-${value}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {hasJpegOutput && (
        <div className="quality-row">
          <div className="quality-label-row">
            <label htmlFor="jpg-quality">JPG 质量</label>
            <span className="quality-value">{settings.quality}%</span>
          </div>
          <input
            id="jpg-quality"
            type="range"
            min={50}
            max={100}
            step={1}
            value={settings.quality}
            onChange={(event) =>
              onChangeSettings((previous) => ({
                ...previous,
                quality: Number(event.target.value),
              }))
            }
            disabled={isBatchRunning}
          />
          <div className="range-scale">
            <span>体积更小</span>
            <span>画质更高</span>
          </div>
        </div>
      )}

      {backgroundRelevant && (
        <label className="background-row">
          <span className="bg-preview" aria-hidden="true">
            <span style={{ backgroundColor: settings.background }} />
          </span>
          <span className="background-copy">
            <strong>透明 PNG 转 JPG 的底色</strong>
            <small>默认白色 · 其余透明区域会保留透明度</small>
          </span>
          <input
            type="color"
            value={settings.background}
            onChange={(event) =>
              onChangeSettings((previous) => ({
                ...previous,
                background: event.target.value,
              }))
            }
            aria-label="JPG 透明区域底色"
            disabled={isBatchRunning}
          />
        </label>
      )}

      <div className="export-summary" aria-label="导出前统计">
        <div className="summary-stats">
          <div className="summary-stat success">
            <CheckCircle2 size={16} />
            <strong>{summary.success}</strong>
            <span>可导出</span>
          </div>
          <div className="summary-stat failed">
            <CircleAlert size={16} />
            <strong>{summary.failed}</strong>
            <span>失败</span>
          </div>
          <div className="summary-stat skipped">
            <MinusCircle size={16} />
            <strong>{summary.skipped}</strong>
            <span>跳过</span>
          </div>
        </div>
        <p className="summary-caption">
          按已勾选项目统计。跳过包括未勾选、尚未处理或没有选区的图片。
        </p>
      </div>

      <div className="export-actions">
        <button
          type="button"
          className="button primary full"
          onClick={onOpenExport}
          disabled={summary.success === 0 || isBatchRunning}
          data-testid="open-export"
        >
          <Archive size={17} />
          打包下载 ZIP（{summary.success} 张）
        </button>
        <button
          type="button"
          className="button secondary full"
          onClick={onDownloadCurrent}
          disabled={!canDownloadCurrent || isExportingSingle || isBatchRunning}
          data-testid="download-current"
        >
          {isExportingSingle ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Download size={17} />
          )}
          {isExportingSingle ? '正在编码…' : '下载当前结果'}
        </button>
      </div>

      <p className="card-note">
        <Info size={14} />
        <span>PNG 无损保存；JPG 质量可调。ZIP 内重名文件会自动编号，不覆盖彼此。</span>
      </p>
    </section>
  );
}
