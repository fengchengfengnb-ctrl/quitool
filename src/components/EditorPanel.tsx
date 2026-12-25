import {
  AlertTriangle,
  Brush,
  ChevronsLeftRight,
  Hand,
  Info,
  LoaderCircle,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  SquareDashed,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ImageItem, Point, RepairMode, SelectionShape, StrokeSelection } from '../types';
import { clamp } from '../lib/selections';
import type { Tool, ViewMode } from '../hooks/useWorkspace';

interface EditorPanelProps {
  item: ImageItem;
  mode: RepairMode;
  view: ViewMode;
  tool: Tool;
  brushSize: number;
  locked: boolean;
  isProcessing: boolean;
  canUndo: boolean;
  onChangeView: (view: ViewMode) => void;
  onChangeTool: (tool: Tool) => void;
  onChangeBrushSize: (size: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onRemoveShape: (shapeId: string) => void;
  onCreateRect: (x: number, y: number, width: number, height: number) => void;
  onCreateStroke: (points: Point[], radius: number) => void;
  onProcess: () => void;
  onChangeMode: (mode: RepairMode) => void;
}

type Draft =
  | { kind: 'rect'; start: Point; current: Point }
  | { kind: 'stroke'; points: Point[]; radius: number };

type Gesture =
  | { type: 'pan'; pointerId: number; startX: number; startY: number; startPan: Point }
  | { type: 'compare'; pointerId: number }
  | {
      type: 'pinch';
      startDistance: number;
      startZoom: number;
      startPan: Point;
      startMidX: number;
      startMidY: number;
    };

interface ViewportSize {
  width: number;
  height: number;
}

function normalizedRect(start: Point, current: Point) {
  return {
    x: Math.min(start.x, current.x),
    y: Math.min(start.y, current.y),
    width: Math.abs(current.x - start.x),
    height: Math.abs(current.y - start.y),
  };
}

function drawShape(ctx: CanvasRenderingContext2D, shape: SelectionShape, scaleX: number, scaleY: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 132, 255, 0.26)';
  ctx.strokeStyle = 'rgba(0, 113, 227, 0.92)';
  if (shape.type === 'rect') {
    ctx.setLineDash(shape.origin === 'auto' ? [7 * scaleX, 4 * scaleX] : []);
    ctx.lineWidth = Math.max(1, 1.25 * scaleX);
    ctx.fillRect(shape.x * scaleX, shape.y * scaleY, shape.width * scaleX, shape.height * scaleY);
    ctx.strokeRect(shape.x * scaleX, shape.y * scaleY, shape.width * scaleX, shape.height * scaleY);
  } else {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, shape.radius * 2 * scaleX);
    ctx.beginPath();
    if (shape.points.length === 1) {
      const point = shape.points[0];
      ctx.arc(point.x * scaleX, point.y * scaleY, Math.max(0.5, shape.radius * scaleX), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(shape.points[0].x * scaleX, shape.points[0].y * scaleY);
      for (let index = 1; index < shape.points.length; index += 1) {
        ctx.lineTo(shape.points[index].x * scaleX, shape.points[index].y * scaleY);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function EditorPanel({
  item,
  mode,
  view,
  tool,
  brushSize,
  locked,
  isProcessing,
  canUndo,
  onChangeView,
  onChangeTool,
  onChangeBrushSize,
  onUndo,
  onClear,
  onRemoveShape,
  onCreateRect,
  onCreateStroke,
  onProcess,
  onChangeMode,
}: EditorPanelProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState<ViewportSize>({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [comparePos, setComparePos] = useState(0.5);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const gestureRef = useRef<Gesture | null>(null);
  const drawPointerIdRef = useRef<number | null>(null);
  const comparing = view === 'compare' && !!item.result;

  const setDraft = useCallback((next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setViewport({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (comparing) setComparePos(0.5);
  }, [comparing]);

  const fitScale = useMemo(() => {
    if (viewport.width <= 0 || viewport.height <= 0) return 0;
    return Math.min(
      Math.max(1, viewport.width - 40) / item.width,
      Math.max(1, viewport.height - 40) / item.height,
    );
  }, [item.height, item.width, viewport.height, viewport.width]);
  const baseWidth = item.width * fitScale;
  const baseHeight = item.height * fitScale;

  const zoomBy = useCallback(
    (factor: number) => {
      const next = clamp(zoom * factor, 1, 12);
      setZoom(next);
      if (next === 1) setPan({ x: 0, y: 0 });
    },
    [zoom],
  );

  const fitView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Wheel zoom is deliberately anchored to the pointer. At fit size a normal
  // wheel still scrolls the page; once zoomed, it pans the image.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const handleWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) {
        if (zoom <= 1) return;
        event.preventDefault();
        setPan((previous) => ({
          x: previous.x - event.deltaX,
          y: previous.y - event.deltaY,
        }));
        return;
      }
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const offsetX = event.clientX - centerX;
      const offsetY = event.clientY - centerY;
      const nextZoom = clamp(zoom * Math.exp(-event.deltaY * 0.0025), 1, 12);
      if (nextZoom === 1) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      const imageX = (offsetX - pan.x) / zoom;
      const imageY = (offsetY - pan.y) / zoom;
      setZoom(nextZoom);
      setPan({ x: offsetX - imageX * nextZoom, y: offsetY - imageY * nextZoom });
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [pan.x, pan.y, zoom]);

  const clientToImage = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const stage = stageRef.current;
      if (!stage) return null;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const point = {
        x: ((clientX - rect.left) / rect.width) * item.width,
        y: ((clientY - rect.top) / rect.height) * item.height,
      };
      if (point.x < 0 || point.y < 0 || point.x > item.width || point.y > item.height) return null;
      return point;
    },
    [item.height, item.width],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return;
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const count = pointersRef.current.size;
      const viewportRect = event.currentTarget.getBoundingClientRect();

      if (count === 2) {
        // A second finger switches to pinch zoom, cancelling any brush or box
        // started by the first finger so gestures never leave stray selections.
        setDraft(null);
        drawPointerIdRef.current = null;
        const points = Array.from(pointersRef.current.values());
        gestureRef.current = {
          type: 'pinch',
          startDistance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y),
          startZoom: zoom,
          startPan: pan,
          startMidX: (points[0].x + points[1].x) / 2 - (viewportRect.left + viewportRect.width / 2),
          startMidY: (points[0].y + points[1].y) / 2 - (viewportRect.top + viewportRect.height / 2),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if (count > 2) return;

      if (tool === 'pan' || (event.pointerType === 'mouse' && event.button === 1)) {
        gestureRef.current = {
          type: 'pan',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startPan: pan,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }

      if (comparing) {
        gestureRef.current = { type: 'compare', pointerId: event.pointerId };
        const position = clamp((event.clientX - viewportRect.left) / viewportRect.width, 0, 1);
        setComparePos(position);
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }

      if (locked) return;
      const point = clientToImage(event.clientX, event.clientY);
      if (!point) return;
      drawPointerIdRef.current = event.pointerId;
      gestureRef.current = null;
      if (tool === 'rect') {
        setDraft({ kind: 'rect', start: point, current: point });
      } else {
        setDraft({ kind: 'stroke', points: [point], radius: brushSize / 2 });
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    [brushSize, clientToImage, comparing, locked, pan, setDraft, tool, zoom],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!pointersRef.current.has(event.pointerId)) return;
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const gesture = gestureRef.current;
      const viewportRect = event.currentTarget.getBoundingClientRect();

      if (gesture?.type === 'pinch') {
        if (pointersRef.current.size < 2) return;
        const points = Array.from(pointersRef.current.values());
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        const ratio = distance / Math.max(1, gesture.startDistance);
        const nextZoom = clamp(gesture.startZoom * ratio, 1, 12);
        const midX = (points[0].x + points[1].x) / 2 - (viewportRect.left + viewportRect.width / 2);
        const midY = (points[0].y + points[1].y) / 2 - (viewportRect.top + viewportRect.height / 2);
        const anchorX = (gesture.startMidX - gesture.startPan.x) / gesture.startZoom;
        const anchorY = (gesture.startMidY - gesture.startPan.y) / gesture.startZoom;
        setZoom(nextZoom);
        setPan(
          nextZoom === 1
            ? { x: 0, y: 0 }
            : { x: midX - anchorX * nextZoom, y: midY - anchorY * nextZoom },
        );
        event.preventDefault();
        return;
      }

      if (gesture?.type === 'pan' && gesture.pointerId === event.pointerId) {
        setPan({
          x: gesture.startPan.x + (event.clientX - gesture.startX),
          y: gesture.startPan.y + (event.clientY - gesture.startY),
        });
        event.preventDefault();
        return;
      }

      if (gesture?.type === 'compare' && gesture.pointerId === event.pointerId) {
        setComparePos(
          clamp((event.clientX - viewportRect.left) / viewportRect.width, 0, 1),
        );
        event.preventDefault();
        return;
      }

      const currentDraft = draftRef.current;
      if (!currentDraft || drawPointerIdRef.current !== event.pointerId) return;
      const point = clientToImage(event.clientX, event.clientY);
      if (!point) return;
      const clampedPoint = {
        x: clamp(point.x, 0, item.width),
        y: clamp(point.y, 0, item.height),
      };
      if (currentDraft.kind === 'rect') {
        setDraft({ ...currentDraft, current: clampedPoint });
      } else {
        const last = currentDraft.points[currentDraft.points.length - 1];
        const minimumDistance = Math.max(0.75, 1.4 / Math.max(0.1, fitScale * zoom));
        if (Math.hypot(clampedPoint.x - last.x, clampedPoint.y - last.y) >= minimumDistance) {
          setDraft({ ...currentDraft, points: [...currentDraft.points, clampedPoint] });
        }
      }
      event.preventDefault();
    },
    [clientToImage, fitScale, item.height, item.width, setDraft, zoom],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
      if (!pointersRef.current.has(event.pointerId)) return;
      pointersRef.current.delete(event.pointerId);
      const gesture = gestureRef.current;
      if (gesture?.type === 'pinch') {
        if (pointersRef.current.size < 2) {
          gestureRef.current = null;
          setDraft(null);
          drawPointerIdRef.current = null;
        }
        event.preventDefault();
        return;
      }
      if (gesture && 'pointerId' in gesture && gesture.pointerId === event.pointerId) {
        gestureRef.current = null;
        event.preventDefault();
        return;
      }
      if (drawPointerIdRef.current !== event.pointerId) return;
      const currentDraft = draftRef.current;
      drawPointerIdRef.current = null;
      setDraft(null);
      if (cancelled || !currentDraft) {
        event.preventDefault();
        return;
      }
      if (currentDraft.kind === 'rect') {
        const rect = normalizedRect(currentDraft.start, currentDraft.current);
        if (rect.width >= 2 && rect.height >= 2) {
          onCreateRect(rect.x, rect.y, rect.width, rect.height);
        }
      } else if (currentDraft.points.length > 0) {
        onCreateStroke(currentDraft.points, currentDraft.radius);
      }
      event.preventDefault();
    },
    [onCreateRect, onCreateStroke, setDraft],
  );

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const overlayWidth = Math.min(1280, item.width);
    const overlayHeight = Math.max(1, Math.round((item.height * overlayWidth) / item.width));
    if (canvas.width !== overlayWidth || canvas.height !== overlayHeight) {
      canvas.width = overlayWidth;
      canvas.height = overlayHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, overlayWidth, overlayHeight);
    const scaleX = overlayWidth / item.width;
    const scaleY = overlayHeight / item.height;
    for (const shape of item.selections) drawShape(context, shape, scaleX, scaleY);
    if (draft) {
      if (draft.kind === 'rect') {
        const rect = normalizedRect(draft.start, draft.current);
        drawShape(
          context,
          {
            id: 'draft',
            type: 'rect',
            origin: 'manual',
            ...rect,
          },
          scaleX,
          scaleY,
        );
      } else {
        drawShape(
          context,
          {
            id: 'draft',
            type: 'stroke',
            origin: 'manual',
            points: draft.points,
            radius: draft.radius,
          } as StrokeSelection,
          scaleX,
          scaleY,
        );
      }
    }
    // fitScale changes from 0 to its fitted value after the first
    // ResizeObserver measurement, which mounts the stage/canvas. Re-run then so
    // a selection is drawn immediately when switching to another image.
  }, [draft, fitScale, item.height, item.selections, item.width]);

  const autoShapes = item.selections.filter((shape) => shape.origin === 'auto');
  const selectionLabel =
    item.selections.length === 0
      ? '尚未选择'
      : item.selections.some((shape) => shape.type === 'rect')
        ? `${item.selections.length} 个选区 · 请检查覆盖范围`
        : `${item.selections.length} 个画笔选区`;
  const durationSeconds = item.result ? item.result.durationMs / 1000 : 0;
  const resultDuration =
    item.result && !isProcessing
      ? durationSeconds < 0.05
        ? '<0.05 秒'
        : `${durationSeconds < 10 ? durationSeconds.toFixed(1) : Math.round(durationSeconds)} 秒`
      : '';

  return (
    <section className="editor-card card" aria-label="图片编辑区">
      <div className="editor-head">
        <div className="editor-title-wrap">
          <h2 className="editor-title" title={item.name}>
            {item.name}
          </h2>
          <div className="editor-meta">
            <span>
              {item.width} × {item.height}
            </span>
            <span>{item.format === 'jpeg' ? 'JPG' : 'PNG'}</span>
            <span className={`mode-dot ${mode}`}>{mode === 'fast' ? '快速模式' : '精细模式'}</span>
          </div>
        </div>
        <span className={`selection-counter ${item.selections.length > 0 ? 'has-selection' : ''}`}>
          {selectionLabel}
        </span>
      </div>

      <div className="editor-toolbar" role="toolbar" aria-label="选区工具">
        <div className="segmented tool-segmented" role="group" aria-label="编辑工具">
          <button
            type="button"
            className={`tool-button ${tool === 'rect' ? 'active' : ''}`}
            aria-pressed={tool === 'rect'}
            onClick={() => onChangeTool('rect')}
            title="框选：修复矩形内全部区域"
            disabled={comparing}
          >
            <SquareDashed size={18} />
            <span>框选</span>
          </button>
          <button
            type="button"
            className={`tool-button ${tool === 'brush' ? 'active' : ''}`}
            aria-pressed={tool === 'brush'}
            onClick={() => onChangeTool('brush')}
            title="画笔：只涂抹水印笔画"
            disabled={comparing}
          >
            <Brush size={18} />
            <span>画笔</span>
          </button>
          <button
            type="button"
            className={`tool-button ${tool === 'pan' ? 'active' : ''}`}
            aria-pressed={tool === 'pan'}
            onClick={() => onChangeTool('pan')}
            title="移动视图"
          >
            <Hand size={18} />
            <span>移动</span>
          </button>
        </div>

        {!comparing && tool === 'brush' && (
          <label className="brush-size">
            <span>粗细</span>
            <input
              type="range"
              min={4}
              max={120}
              step={2}
              value={brushSize}
              onChange={(event) => onChangeBrushSize(Number(event.target.value))}
              aria-label="画笔粗细"
            />
            <span className="brush-size-value">{brushSize}px</span>
          </label>
        )}

        <span className="toolbar-divider" aria-hidden="true" />
        <div className="toolbar-action-group">
          <button
            type="button"
            className="icon-action"
            onClick={onUndo}
            disabled={!canUndo || locked || comparing}
            title="撤销上一步"
            aria-label="撤销"
          >
            <Undo2 size={17} />
            <span>撤销</span>
          </button>
          <button
            type="button"
            className="icon-action"
            onClick={onClear}
            disabled={item.selections.length === 0 || locked || comparing}
            title="清空当前图片的选区"
            aria-label="清空选区"
          >
            <Trash2 size={17} />
            <span>清空选区</span>
          </button>
        </div>

        <span className="toolbar-spacer" />
        <div className="zoom-controls" role="group" aria-label="缩放图片">
          <button
            type="button"
            className="zoom-button"
            onClick={() => zoomBy(1 / 1.3)}
            disabled={zoom <= 1}
            aria-label="缩小"
            title="缩小"
          >
            <Minus size={17} />
          </button>
          <span className="zoom-readout" aria-label={`当前缩放 ${Math.round(zoom * 100)}%`}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="zoom-button"
            onClick={() => zoomBy(1.3)}
            disabled={zoom >= 12}
            aria-label="放大"
            title="放大"
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            className="zoom-button"
            onClick={fitView}
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            aria-label="适合屏幕"
            title="适合屏幕"
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </div>

      {item.detection === 'running' && (
        <div className="detection-row info">
          <LoaderCircle size={16} className="spin" />
          <span>{item.detectionMessage}</span>
        </div>
      )}
      {item.detection === 'error' && (
        <div className="detection-row warning">
          <AlertTriangle size={16} />
          <span>{item.detectionMessage}</span>
        </div>
      )}
      {item.detection === 'done' && (
        <div className={`detection-row ${autoShapes.length > 0 ? 'candidate' : 'muted'}`}>
          <Info size={16} />
          <span>{item.detectionMessage}</span>
          {autoShapes.length > 0 && (
            <span className="candidate-chips">
              {autoShapes.map((shape, index) => (
                <button
                  key={shape.id}
                  type="button"
                  className="candidate-chip"
                  onClick={() => onRemoveShape(shape.id)}
                  disabled={locked}
                  title="移除这个自动候选"
                  aria-label={`移除自动候选 ${index + 1}`}
                >
                  候选 {index + 1}
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </span>
          )}
        </div>
      )}

      <div className="viewport-shell">
        <div
          ref={viewportRef}
          className={`editor-viewport ${comparing ? 'is-comparing' : ''} ${tool === 'pan' ? 'is-pan' : ''} ${locked ? 'is-locked' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => handlePointerUp(event, false)}
          onPointerCancel={(event) => handlePointerUp(event, true)}
          onContextMenu={(event) => event.preventDefault()}
          data-testid="editor-viewport"
        >
          {fitScale > 0 && (
            <div
              ref={stageRef}
              className="image-stage"
              style={{
                width: `${baseWidth}px`,
                height: `${baseHeight}px`,
                transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom})`,
              }}
            >
              <img
                className="stage-image"
                src={item.blobUrl}
                alt={`原始图片：${item.name}`}
                draggable={false}
              />
              {comparing && item.result ? (
                <img
                  className="stage-image stage-result"
                  src={item.result.url}
                  alt={`修复结果：${item.name}`}
                  draggable={false}
                  style={{ clipPath: `inset(0 0 0 ${comparePos * 100}%)` }}
                />
              ) : (
                <canvas
                  ref={overlayRef}
                  className="selection-overlay"
                  aria-label="水印选区叠加层"
                />
              )}
            </div>
          )}

          {comparing && (
            <>
              <div
                className="compare-divider"
                style={{ left: `${comparePos * 100}%` }}
                aria-hidden="true"
              >
                <span className="compare-handle">
                  <ChevronsLeftRight size={18} />
                </span>
              </div>
              <span className="compare-label left">原图</span>
              <span className="compare-label right">修复结果</span>
            </>
          )}

          {isProcessing && (
            <div className="processing-pill" role="status" aria-live="polite">
              <LoaderCircle size={17} className="spin" />
              <div className="processing-copy">
                <span>{item.progressStage ?? '正在处理'}</span>
                <div className="processing-track" aria-hidden="true">
                  <span style={{ width: `${Math.round((item.progress ?? 0.02) * 100)}%` }} />
                </div>
              </div>
              <span className="processing-percent">
                {Math.round((item.progress ?? 0.02) * 100)}%
              </span>
            </div>
          )}

          {item.selections.length === 0 && !comparing && item.detection === 'done' && !isProcessing && (
            <div className="empty-selection-hint">
              <SquareDashed size={17} />
              <span>用框选或画笔标出水印位置</span>
            </div>
          )}
        </div>
      </div>

      {item.error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={18} />
          <div className="error-copy">
            <strong>这次没有处理成功</strong>
            <span>{item.error}</span>
          </div>
          <div className="error-actions">
            <button
              type="button"
              className="button small secondary"
              onClick={onProcess}
              disabled={locked || item.selections.length === 0}
            >
              <RotateCcw size={15} />
              重试
            </button>
            {mode === 'fine' && (
              <button
                type="button"
                className="button small ghost"
                onClick={() => onChangeMode('fast')}
                disabled={locked}
              >
                改用快速模式
              </button>
            )}
          </div>
        </div>
      )}

      <div className="editor-foot">
        <div className="editor-hint">
          <Info size={15} />
          <span>精细模式会在自动选区内尝试沿笔画修复。手动框选会修复整个矩形，遗漏处可用画笔补选。</span>
        </div>
        <div className="editor-actions">
          {comparing ? (
            <>
              <div className="compare-slider">
                <span>原图</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(comparePos * 100)}
                  onChange={(event) => setComparePos(Number(event.target.value) / 100)}
                  aria-label="原图与修复结果对比位置"
                />
                <span>结果</span>
              </div>
              <button
                type="button"
                className="button large secondary"
                onClick={() => onChangeView('edit')}
              >
                <Pencil size={17} />
                返回修改
              </button>
            </>
          ) : (
            <>
              {item.result && !isProcessing && (
                <button
                  type="button"
                  className="button large secondary"
                  onClick={() => onChangeView('compare')}
                >
                  <ChevronsLeftRight size={17} />
                  查看结果
                </button>
              )}
              <button
                type="button"
                className="button large primary process-button"
                onClick={onProcess}
                disabled={
                  locked ||
                  item.selections.length === 0 ||
                  isProcessing
                }
                title={
                  item.selections.length === 0
                    ? '请先框选或涂抹水印区域'
                    : '只在本机处理当前图片'
                }
              >
                {isProcessing ? <LoaderCircle size={17} className="spin" /> : <Sparkles size={17} />}
                {isProcessing ? '正在处理…' : item.result ? '重新处理' : '处理当前图片'}
              </button>
            </>
          )}
        </div>
        {comparing && item.result && (
          <div className="result-facts">
            已按{mode === 'fast' ? '快速模式' : '精细模式'}处理 · 用时 {resultDuration} · 选区外 0 像素改动
          </div>
        )}
      </div>
    </section>
  );
}
