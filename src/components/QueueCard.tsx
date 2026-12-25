import {
  Check,
  CircleAlert,
  Clock3,
  Copy,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import type { ImageItem, RepairMode } from '../types';
import type { BatchRunState } from '../hooks/useWorkspace';
import { isResultFresh } from '../lib/export';

interface QueueCardProps {
  items: ImageItem[];
  currentId: string | null;
  mode: RepairMode;
  processingIds: Set<string>;
  batch: BatchRunState | null;
  locked: boolean;
  onSelect: (id: string) => void;
  onToggleChecked: (id: string, checked: boolean) => void;
  onSetAllChecked: (checked: boolean) => void;
  onRemove: (id: string) => void;
  onOpenApply: () => void;
  onRunBatch: () => void;
  onCancelBatch: () => void;
  onRetry: (id: string) => void;
  onRetryFailed: () => void;
  currentHasSelection: boolean;
}

type StatusKey = 'needs-confirmation' | 'pending' | 'processing' | 'done' | 'failed';

function ThumbnailSelectionOverlay({ item }: { item: ImageItem }) {
  if (item.selections.length === 0) return null;
  const strokeWidth = Math.max(1.2, Math.min(item.width, item.height) * 0.005);
  return (
    <svg
      className="thumb-selection"
      viewBox={`0 0 ${item.width} ${item.height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {item.selections.map((shape) =>
        shape.type === 'rect' ? (
          <rect
            key={shape.id}
            x={shape.x}
            y={shape.y}
            width={shape.width}
            height={shape.height}
            fill="rgba(10, 132, 255, 0.28)"
            stroke="rgba(0, 113, 227, 0.92)"
            strokeWidth={strokeWidth}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={shape.origin === 'auto' ? '4 3' : undefined}
          />
        ) : shape.points.length === 1 ? (
          <circle
            key={shape.id}
            cx={shape.points[0].x}
            cy={shape.points[0].y}
            r={shape.radius}
            fill="rgba(10, 132, 255, 0.38)"
          />
        ) : (
          <path
            key={shape.id}
            d={`M ${shape.points.map((point) => `${point.x} ${point.y}`).join(' L ')}`}
            fill="none"
            stroke="rgba(10, 132, 255, 0.42)"
            strokeWidth={shape.radius * 2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </svg>
  );
}

function statusFor(
  item: ImageItem,
  mode: RepairMode,
  processingIds: Set<string>,
): { key: StatusKey; label: string; hint: string } {
  if (processingIds.has(item.id)) {
    return {
      key: 'processing',
      label: '处理中',
      hint: item.progressStage ?? '正在处理这张图片',
    };
  }
  if (item.error) {
    return { key: 'failed', label: '失败', hint: item.error };
  }
  if (isResultFresh(item, mode)) {
    return { key: 'done', label: '已完成', hint: '已生成修复结果，可以导出' };
  }
  if (item.selections.length === 0) {
    return {
      key: 'needs-confirmation',
      label: '待确认',
      hint: '还没有选区：请先框选或涂抹水印，未选择时不会批量处理',
    };
  }
  return { key: 'pending', label: '待处理', hint: '选区已就绪，等待处理' };
}

function StatusIcon({ status }: { status: StatusKey }) {
  if (status === 'processing') return <LoaderCircle size={12} className="spin" />;
  if (status === 'done') return <Check size={12} strokeWidth={2.6} />;
  if (status === 'failed') return <CircleAlert size={12} />;
  if (status === 'pending') return <Clock3 size={12} />;
  return <Clock3 size={12} />;
}

export function QueueCard({
  items,
  currentId,
  mode,
  processingIds,
  batch,
  locked,
  onSelect,
  onToggleChecked,
  onSetAllChecked,
  onRemove,
  onOpenApply,
  onRunBatch,
  onCancelBatch,
  onRetry,
  onRetryFailed,
  currentHasSelection,
}: QueueCardProps) {
  const stripRef = useRef<HTMLUListElement>(null);
  const checkedCount = items.filter((item) => item.checked).length;
  const allChecked = items.length > 0 && checkedCount === items.length;
  const hasFailed = items.some((item) => item.error);
  const activeBatch = batch?.running === true;

  useEffect(() => {
    if (!currentId) return;
    const active = stripRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(currentId)}"]`);
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  }, [currentId]);

  const statuses = useMemo(
    () => new Map(items.map((item) => [item.id, statusFor(item, mode, processingIds)])),
    [items, mode, processingIds],
  );

  const processedCount = batch
    ? Math.min(batch.total, batch.done + batch.failed + batch.skipped)
    : 0;

  return (
    <section className="queue-card card" aria-labelledby="queue-title">
      <div className="section-head">
        <div>
          <h3 id="queue-title">
            图片队列
            <span className="title-count">{items.length}</span>
          </h3>
          <p>横向滑动浏览 · 勾选决定批量操作范围 · 移出仅影响本次队列</p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={() => onSetAllChecked(!allChecked)}
          disabled={items.length === 0 || activeBatch || processingIds.size > 0}
        >
          {allChecked ? '取消全选' : '全选'}
        </button>
      </div>

      <ul className="thumb-strip" ref={stripRef} aria-label="图片缩略图列表">
        {items.map((item, index) => {
          const status = statuses.get(item.id)!;
          const isCurrent = item.id === currentId;
          const isProcessing = processingIds.has(item.id);
          return (
            <li
              key={item.id}
              className={`thumb-card ${isCurrent ? 'is-current' : ''} ${!item.checked ? 'is-unchecked' : ''}`}
              data-item-id={item.id}
              data-current={isCurrent ? 'true' : 'false'}
              data-detection={item.detection}
              data-selection-count={item.selections.length}
              data-status={status.key}
              title={!item.checked ? '未勾选：不参与批量应用或批量处理' : undefined}
            >
              <label className="thumb-checkbox" title={item.checked ? '已勾选：参与批量操作' : '未勾选：不参与批量操作'}>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(event) => onToggleChecked(item.id, event.target.checked)}
                  aria-label={`${item.checked ? '取消勾选' : '勾选'} ${item.name}`}
                />
                <span className="checkbox-visual" aria-hidden="true">
                  {item.checked && <Check size={12} strokeWidth={3} />}
                </span>
              </label>

              <button
                type="button"
                className="thumb-select"
                onClick={() => onSelect(item.id)}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={`切换到 ${item.name}`}
                title={`${item.name} · ${status.hint}`}
              >
                <span className="thumb-image-wrap">
                  <img src={item.thumbUrl} alt="" draggable={false} />
                  <ThumbnailSelectionOverlay item={item} />
                  <span className="thumb-index">{String(index + 1).padStart(2, '0')}</span>
                  {isProcessing && (
                    <span className="thumb-progress" aria-hidden="true">
                      <span style={{ width: `${Math.round((item.progress ?? 0.05) * 100)}%` }} />
                    </span>
                  )}
                </span>
                <span className="thumb-name" title={item.name}>
                  {item.name}
                </span>
                <span className={`status-pill ${status.key}`} title={status.hint}>
                  <StatusIcon status={status.key} />
                  {status.label}
                </span>
              </button>

              {status.key === 'failed' && !activeBatch ? (
                <button
                  type="button"
                  className="thumb-retry"
                  onClick={() => onRetry(item.id)}
                  aria-label={`重试 ${item.name}`}
                  title="重试这张图片"
                >
                  <RefreshCw size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  className="thumb-remove"
                  onClick={() => onRemove(item.id)}
                  aria-label={`移除 ${item.name}`}
                  title="移出队列"
                  disabled={isProcessing || activeBatch}
                >
                  <X size={13} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {batch && (
        <div
          className={`batch-progress ${batch.cancelled ? 'cancelled' : batch.completed ? 'completed' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="batch-progress-head">
            <span>
              {batch.running ? (
                <>
                  <LoaderCircle size={15} className="spin" /> 正在批量处理
                </>
              ) : batch.cancelled ? (
                <>
                  <XCircle size={15} /> 已取消剩余任务
                </>
              ) : (
                <>
                  <Check size={15} /> 批量处理完成
                </>
              )}
            </span>
            <span className="batch-progress-count">
              {processedCount} / {batch.total}
            </span>
          </div>
          <div
            className="batch-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={batch.total}
            aria-valuenow={processedCount}
            aria-label="批量处理进度"
          >
            <span style={{ width: `${batch.total ? (processedCount / batch.total) * 100 : 100}%` }} />
          </div>
          <div className="batch-progress-stats">
            <span>成功 {batch.done}</span>
            <span>失败 {batch.failed}</span>
            <span>跳过 {batch.skipped}</span>
            {!batch.running && hasFailed && (
              <button
                type="button"
                className="text-button inline"
                onClick={onRetryFailed}
              >
                重试失败项
              </button>
            )}
          </div>
        </div>
      )}

      <div className="batch-bar">
        <button
          type="button"
          className="button secondary"
          onClick={onOpenApply}
          disabled={!currentHasSelection || locked || items.length < 2}
          title={
            !currentHasSelection
              ? '请先在当前图片上选择水印区域'
              : items.length < 2
                ? '再添加一张图片后即可复用选区'
                : '把当前选区形状和相对位置复用到其他图片'
          }
          data-testid="open-apply"
        >
          <Copy size={17} />
          将选区应用到其他图片…
        </button>
        {activeBatch ? (
          <button type="button" className="button danger-ghost" onClick={onCancelBatch}>
            <XCircle size={17} />
            取消剩余任务
          </button>
        ) : (
          <button
            type="button"
            className="button primary"
            onClick={onRunBatch}
            disabled={checkedCount === 0 || locked}
            data-testid="batch-process"
          >
            <Sparkles size={17} />
            批量处理（已选 {checkedCount}）
          </button>
        )}
      </div>
    </section>
  );
}
