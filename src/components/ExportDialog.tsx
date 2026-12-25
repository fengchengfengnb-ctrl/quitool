import {
  Archive,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  MinusCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ExportSettings } from '../types';
import type { ExportSummary, ZipBuildResult } from '../lib/export';
import { Modal } from './Modal';

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  summary: ExportSummary;
  settings: ExportSettings;
  hasJpegOutput: boolean;
  onConfirm: (onProgress: (finished: number, total: number) => void) => Promise<ZipBuildResult>;
  onToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ExportDialog({
  open,
  onClose,
  summary,
  settings,
  hasJpegOutput,
  onConfirm,
  onToast,
}: ExportDialogProps) {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({ finished: 0, total: summary.success });
  const [result, setResult] = useState<ZipBuildResult | null>(null);
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    if (!open) return;
    setExporting(false);
    setResult(null);
    setExportError('');
    setProgress({ finished: 0, total: summary.success });
    // Reset only when the dialog opens; live summary may change while hidden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    if (!exporting) onClose();
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setResult(null);
    setExportError('');
    setProgress({ finished: 0, total: summary.success });
    try {
      const outcome = await onConfirm((finished, total) => setProgress({ finished, total }));
      setResult(outcome);
      if (outcome.blob) {
        onToast(
          `ZIP 已生成并开始下载：成功 ${outcome.exported} 张${outcome.failed > 0 ? `，失败 ${outcome.failed} 张` : ''}。`,
          outcome.failed > 0 ? 'warning' : 'success',
        );
      } else {
        setExportError('没有生成 ZIP：当前没有可编码的成功结果。请返回处理后重试。');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setExportError(`打包失败：${message}`);
      onToast(`打包失败：${message}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const formatLabel =
    settings.format === 'original' ? '原始格式' : settings.format === 'jpg' ? 'JPG' : 'PNG';
  const hasResult = !!result?.blob;

  return (
    <Modal
      open={open}
      onClose={close}
      eyebrow="导出确认"
      title="打包下载 ZIP"
      testId="export-dialog"
      footer={
        <>
          <button type="button" className="button secondary" onClick={close} disabled={exporting}>
            {hasResult ? '完成' : '取消'}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void handleExport()}
            disabled={exporting || summary.success === 0}
            data-autofocus="true"
            data-testid="confirm-export"
          >
            {exporting ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <Archive size={17} />
            )}
            {exporting ? '正在生成 ZIP…' : hasResult ? '再次导出' : '开始导出 ZIP'}
          </button>
        </>
      }
    >
      <p className="dialog-intro">
        ZIP 只包含<strong>已勾选且已有最新修复结果</strong>的图片。每张图片都会以原始像素尺寸导出，选区外像素在编码前保持零改动。
      </p>

      <div className="export-dialog-stats">
        <div className="dialog-stat success">
          <CheckCircle2 size={18} />
          <strong>{summary.success}</strong>
          <span>成功 · 将写入 ZIP</span>
        </div>
        <div className="dialog-stat failed">
          <CircleAlert size={18} />
          <strong>{summary.failed}</strong>
          <span>失败 · 不会写入 ZIP</span>
        </div>
        <div className="dialog-stat skipped">
          <MinusCircle size={18} />
          <strong>{summary.skipped}</strong>
          <span>跳过 · 不会写入 ZIP</span>
        </div>
      </div>

      <div className="export-spec">
        <div>
          <span>导出格式</span>
          <strong>{formatLabel}</strong>
        </div>
        {hasJpegOutput && (
          <div>
            <span>JPG 质量</span>
            <strong>{settings.quality}%</strong>
          </div>
        )}
        {settings.format === 'jpg' && (
          <div>
            <span>透明区域底色</span>
            <strong className="spec-color">
              <i style={{ backgroundColor: settings.background }} />
              {settings.background.toUpperCase()}
            </strong>
          </div>
        )}
      </div>

      <p className="dialog-footnote">
        同名文件会自动编号（如“封面 (2).jpg”），不会互相覆盖。导出过程不会上传任何数据。
      </p>

      {(exporting || progress.finished > 0) && !hasResult && (
        <div className="export-progress" role="status" aria-live="polite">
          <div className="export-progress-head">
            <span>{exporting ? '正在编码并打包…' : '打包完成'}</span>
            <span>
              {progress.finished} / {progress.total}
            </span>
          </div>
          <div className="export-progress-track">
            <span
              style={{
                width: `${progress.total > 0 ? (progress.finished / progress.total) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      {exportError && (
        <div className="error-banner" role="alert">
          <CircleAlert size={18} />
          <div className="error-copy">
            <strong>没有完成打包</strong>
            <span>{exportError}</span>
          </div>
        </div>
      )}

      {result && (
        <div className={`export-result ${hasResult ? 'success' : 'failed'}`} role="status">
          {hasResult ? <CheckCircle2 size={20} /> : <CircleAlert size={20} />}
          <div>
            <strong>
              {hasResult
                ? 'ZIP 已生成并开始下载'
                : 'ZIP 没有生成，请检查失败信息'}
            </strong>
            <span>
              成功 {result.exported} 张 · 失败 {result.failed} 张 · 跳过 {result.skipped} 张。
              下载由浏览器完成，文件保存在你的设备上。
            </span>
            {result.errors.length > 0 && (
              <ul className="export-error-list">
                {result.errors.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

