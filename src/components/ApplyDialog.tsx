import { Check, Copy, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ImageItem } from '../types';
import type { ApplyPreview, ApplyScope } from '../hooks/useWorkspace';
import { Modal } from './Modal';

interface ApplyDialogProps {
  open: boolean;
  onClose: () => void;
  source: ImageItem | null;
  items: ImageItem[];
  previewApply: (scope: ApplyScope, overwrite: boolean) => ApplyPreview;
  onApply: (scope: ApplyScope, overwrite: boolean) => ApplyPreview;
}

export function ApplyDialog({
  open,
  onClose,
  source,
  items,
  previewApply,
  onApply,
}: ApplyDialogProps) {
  const [scope, setScope] = useState<ApplyScope>('checked');
  const [overwrite, setOverwrite] = useState(false);

  useEffect(() => {
    if (!open) return;
    setScope('checked');
    setOverwrite(false);
  }, [open]);

  const preview = previewApply(scope, overwrite);
  const otherItems = items.filter((item) => item.id !== source?.id);
  const checkedTargets = otherItems.filter((item) => item.checked).length;
  const manualCount = otherItems.filter((item) => item.selections.some((shape) => shape.origin === 'manual')).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="批量复用"
      title="将选区应用到其他图片"
      testId="apply-dialog"
      footer={
        <>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="button primary"
            disabled={preview.eligible === 0}
            onClick={() => {
              onApply(scope, overwrite);
              onClose();
            }}
            data-autofocus="true"
          >
            <Copy size={17} />
            应用选区（{preview.eligible} 张）
          </button>
        </>
      }
    >
      <p className="dialog-intro">
        复用的是选区的形状和相对位置：以当前图片的宽高为基准，分别按横向、纵向比例映射到目标图。每张图片都使用自己的背景进行修复。
      </p>

      <fieldset className="dialog-fieldset">
        <legend>应用到哪些图片</legend>
        <div className="choice-list">
          <label className={`choice-card ${scope === 'checked' ? 'selected' : ''}`}>
            <input
              type="radio"
              name="apply-scope"
              checked={scope === 'checked'}
              onChange={() => setScope('checked')}
            />
            <span className="choice-visual">
              {scope === 'checked' && <Check size={14} strokeWidth={2.8} />}
            </span>
            <span className="choice-copy">
              <strong>已勾选的图片</strong>
              <small>除当前图片外，另有 {checkedTargets} 张已勾选</small>
            </span>
          </label>
          <label className={`choice-card ${scope === 'all' ? 'selected' : ''}`}>
            <input
              type="radio"
              name="apply-scope"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
            />
            <span className="choice-visual">
              {scope === 'all' && <Check size={14} strokeWidth={2.8} />}
            </span>
            <span className="choice-copy">
              <strong>全部其他图片</strong>
              <small>队列内除当前图片外的 {otherItems.length} 张</small>
            </span>
          </label>
        </div>
      </fieldset>

      <label className={`overwrite-row ${overwrite ? 'selected' : ''}`}>
        <input
          type="checkbox"
          checked={overwrite}
          onChange={(event) => setOverwrite(event.target.checked)}
        />
        <span className="checkbox-visual" aria-hidden="true">
          {overwrite && <Check size={12} strokeWidth={3} />}
        </span>
        <span>
          <strong>覆盖目标图片已有的手动选区</strong>
          <small>
            默认关闭：已有手动选区的目标会跳过。当前队列中共有 {manualCount} 张图片带手动选区。
          </small>
        </span>
      </label>

      <div className="dialog-callout">
        <ShieldCheck size={18} />
        <div>
          <strong>
            将应用到 {preview.eligible} 张
            {preview.skippedManual > 0 ? `，跳过 ${preview.skippedManual} 张已有手动选区` : ''}
          </strong>
          <span>应用后不会立刻修复。你可以先看缩略图预览，再逐张微调。批量应用可一次撤销，恢复各图之前的选区。</span>
        </div>
      </div>
    </Modal>
  );
}

