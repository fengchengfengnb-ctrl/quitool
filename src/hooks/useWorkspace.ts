import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ExportSettings,
  HistoryEntry,
  ImageItem,
  Point,
  RepairMode,
  SelectionShape,
  ToastMessage,
} from '../types';
import { candidatesToSelections, type WatermarkCandidate } from '../lib/detection';
import type { EngineResponse } from '../lib/engineProtocol';
import {
  buildZip,
  encodeItemResult,
  exportFilename,
  isResultFresh,
  summarizeExport,
  triggerDownload,
  type ExportSummary,
  type ZipBuildResult,
} from '../lib/export';
import { makeId } from '../lib/ids';
import {
  decodeFileToImageData,
  pixelsToPngBlob,
  prepareImport,
  validateImageFile,
  type DetectionBitmap,
} from '../lib/image';
import {
  countMask,
  createRect,
  createStroke,
  hasManualSelection,
  mapSelections,
  rasterizeSelections,
} from '../lib/selections';

export type Tool = 'rect' | 'brush' | 'pan';
export type ViewMode = 'edit' | 'compare';
export type ProcessOutcome = 'success' | 'failed' | 'cancelled' | 'skipped';
export type ApplyScope = 'checked' | 'all';

export interface BatchRunState {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  skipped: number;
  cancelled?: boolean;
  completed?: boolean;
}

export interface ApplyPreview {
  totalTargets: number;
  eligible: number;
  skippedManual: number;
}

class EngineJobError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'EngineJobError';
    this.code = code;
  }
}

class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}

interface RepairJob {
  worker: Worker;
  cancel: () => void;
  fromBatch: boolean;
  batchToken: number;
  itemId: string;
}

interface PendingDetectorJob {
  jobId: string;
  resolve: (candidates: WatermarkCandidate[]) => void;
  reject: (error: Error) => void;
  itemId: string;
}

function assetUrl(relativePath: string): string {
  return new URL(relativePath, document.baseURI).href;
}

function makeDefaultSettings(): ExportSettings {
  return { format: 'original', quality: 92, background: '#ffffff' };
}

function formatModeName(mode: RepairMode): string {
  return mode === 'fast' ? '快速模式' : '精细模式';
}

function friendlyImportError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/memory|allocation|out of memory/i.test(message)) {
    return '这张图片过大，浏览器没有足够内存读取它';
  }
  return message || '无法读取这张图片，请确认文件未损坏';
}

function friendlyRepairError(error: unknown, mode: RepairMode): string {
  if (error instanceof EngineJobError) {
    if (error.code === 'OUT_OF_MEMORY') {
      return '本机可用内存不足，处理没有完成。请关闭其他页面、缩小选区后重试，或改用快速模式。';
    }
    if (error.code === 'MODEL_LOAD_FAILED') {
      return mode === 'fine'
        ? `精细模式的本机纹理模型加载失败。请检查网络后重试，或切换到快速模式。`
        : '处理资源加载失败，请重试。';
    }
    return `处理失败：${error.message}。请重试${mode === 'fine' ? '，或切换到快速模式' : ''}。`;
  }
  return `处理失败：${error instanceof Error ? error.message : String(error)}。请重试。`;
}

function releaseResultUrls(item: ImageItem): void {
  if (item.result) URL.revokeObjectURL(item.result.url);
}

function batchConcurrency(): number {
  if (typeof window === 'undefined') return 1;
  const narrow = window.matchMedia('(max-width: 767px)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const navigatorWithHints = navigator as Navigator & { deviceMemory?: number };
  const lowMemory = (navigatorWithHints.deviceMemory ?? 8) <= 4;
  const lowCpu = (navigator.hardwareConcurrency ?? 8) <= 4;
  return narrow || coarse || lowMemory || lowCpu ? 1 : 2;
}

export function useWorkspace() {
  const [items, setItemsState] = useState<ImageItem[]>([]);
  const itemsRef = useRef<ImageItem[]>([]);
  const [currentId, setCurrentIdState] = useState<string | null>(null);
  const currentIdRef = useRef<string | null>(null);
  const [mode, setModeState] = useState<RepairMode>('fast');
  const modeRef = useRef<RepairMode>('fast');
  const [history, setHistoryState] = useState<HistoryEntry[]>([]);
  const historyRef = useRef<HistoryEntry[]>([]);
  const [view, setViewState] = useState<ViewMode>('edit');
  const viewRef = useRef<ViewMode>('edit');
  const [tool, setToolState] = useState<Tool>('rect');
  const toolRef = useRef<Tool>('rect');
  const [brushSize, setBrushSizeState] = useState(28);
  const brushSizeRef = useRef(28);
  const [settings, setSettingsState] = useState<ExportSettings>(makeDefaultSettings);
  const settingsRef = useRef<ExportSettings>(settings);
  const [processingIds, setProcessingIdsState] = useState<Set<string>>(new Set());
  const processingIdsRef = useRef<Set<string>>(new Set());
  const [batch, setBatchState] = useState<BatchRunState | null>(null);
  const batchRunningRef = useRef(false);
  const batchTokenRef = useRef(0);
  const batchStatsRef = useRef<{ total: number; done: number; failed: number; skipped: number } | null>(null);
  const [importingCount, setImportingCount] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(0);
  const [isExportingSingle, setIsExportingSingle] = useState(false);

  const detectorWorkerRef = useRef<Worker | null>(null);
  const pendingDetectorRef = useRef<PendingDetectorJob | null>(null);
  const detectionChainRef = useRef<Promise<void>>(Promise.resolve());
  const detectionDimsRef = useRef<Map<string, { width: number; height: number }>>(new Map());
  const activeRepairJobsRef = useRef<Map<string, RepairJob>>(new Map());

  const commitItems = useCallback((updater: (previous: ImageItem[]) => ImageItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItemsState(next);
  }, []);

  const toast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      toastCounter.current += 1;
      const id = toastCounter.current;
      setToasts((previous) => [...previous.slice(-3), { id, text, tone }]);
      window.setTimeout(
        () => {
          setToasts((previous) => previous.filter((message) => message.id !== id));
        },
        tone === 'error' || tone === 'warning' ? 6500 : 4500,
      );
    },
    [],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((previous) => previous.filter((message) => message.id !== id));
  }, []);

  const changeView = useCallback((next: ViewMode) => {
    viewRef.current = next;
    setViewState(next);
  }, []);

  const changeTool = useCallback((next: Tool) => {
    toolRef.current = next;
    setToolState(next);
  }, []);

  const changeBrushSize = useCallback((next: number) => {
    brushSizeRef.current = next;
    setBrushSizeState(next);
  }, []);

  const changeSettings = useCallback((updater: (previous: ExportSettings) => ExportSettings) => {
    const next = updater(settingsRef.current);
    settingsRef.current = next;
    setSettingsState(next);
  }, []);

  const updateProcessing = useCallback((updater: (previous: Set<string>) => Set<string>) => {
    const next = updater(new Set(processingIdsRef.current));
    processingIdsRef.current = next;
    setProcessingIdsState(next);
  }, []);

  const updateBatchState = useCallback((state: BatchRunState | null) => {
    setBatchState(state);
  }, []);

  const pushHistory = useCallback((entry: HistoryEntry) => {
    const next = [...historyRef.current, entry].slice(-80);
    historyRef.current = next;
    setHistoryState(next);
  }, []);

  /**
   * The single write path for selections. It invalidates results, bumps the
   * selection version and records one undo step for all changed images.
   */
  const commitSelectionChanges = useCallback(
    (
      updates: Array<{ id: string; selections: SelectionShape[] }>,
      label: string,
      options: { recordHistory?: boolean; fromDetection?: boolean } = {},
    ): number => {
      if (updates.length === 0) return 0;
      const byId = new Map(updates.map((update) => [update.id, update.selections]));
      const previous: HistoryEntry['previous'] = [];
      let currentAffected = false;
      let changedCount = 0;
      const next = itemsRef.current.map((item) => {
        const selections = byId.get(item.id);
        if (!selections) return item;
        if (selections === item.selections) return item;
        if (item.result) URL.revokeObjectURL(item.result.url);
        if (options.recordHistory !== false) {
          previous.push({ id: item.id, selections: item.selections });
        }
        changedCount += 1;
        if (item.id === currentIdRef.current) currentAffected = true;
        const wasDetecting = item.detection === 'running';
        return {
          ...item,
          selections,
          selectionVersion: item.selectionVersion + 1,
          result: undefined,
          error: undefined,
          progress: undefined,
          progressStage: undefined,
          autoSelectionCount: selections.filter((shape) => shape.origin === 'auto').length,
          detection: wasDetecting ? 'done' : item.detection,
          detectionMessage:
            wasDetecting && !options.fromDetection ? '已切换为手动选区。' : item.detectionMessage,
        } satisfies ImageItem;
      });

      if (changedCount === 0) return 0;
      if (options.recordHistory !== false && previous.length > 0) {
        pushHistory({ label, previous });
      }
      commitItems(() => next);
      if (currentAffected && viewRef.current === 'compare') changeView('edit');
      return changedCount;
    },
    [changeView, commitItems, pushHistory],
  );

  const applyDetectorResult = useCallback(
    (
      itemId: string,
      candidates: WatermarkCandidate[],
      detectionWidth: number,
      detectionHeight: number,
    ) => {
      const item = itemsRef.current.find((candidate) => candidate.id === itemId);
      if (!item || item.detection !== 'running' || item.selections.length > 0 || item.result) return;
      const selections = candidatesToSelections(
        candidates,
        detectionWidth,
        detectionHeight,
        item.width,
        item.height,
      );
      const message = selections.length
        ? `已标出 ${selections.length} 处疑似水印，请确认、清除或补充选区后再处理。`
        : '未发现高置信度水印候选，请手动框选或涂抹水印区域。';
      commitItems((previous) =>
        previous.map((candidate) =>
          candidate.id === itemId &&
          candidate.detection === 'running' &&
          candidate.selections.length === 0 &&
          !candidate.result
            ? {
                ...candidate,
                selections,
                selectionVersion: candidate.selectionVersion + 1,
                detection: 'done' as const,
                detectionMessage: message,
                autoSelectionCount: selections.length,
              }
            : candidate,
        ),
      );
    },
    [commitItems],
  );

  const markDetectionError = useCallback(
    (itemId: string) => {
      commitItems((previous) =>
        previous.map((item) =>
          item.id === itemId && item.detection === 'running'
            ? {
                ...item,
                detection: 'error' as const,
                detectionMessage: '自动识别暂不可用，请手动框选或涂抹水印区域。',
              }
            : item,
        ),
      );
    },
    [commitItems],
  );

  const ensureDetectorWorker = useCallback((): Worker => {
    if (detectorWorkerRef.current) return detectorWorkerRef.current;
    const worker = new Worker(new URL('../workers/detector.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<EngineResponse>) => {
      const message = event.data;
      const pending = pendingDetectorRef.current;
      if (!pending || message.jobId !== pending.jobId) return;
      if (message.type === 'detect-result') {
        pendingDetectorRef.current = null;
        pending.resolve(message.candidates);
      } else if (message.type === 'error') {
        pendingDetectorRef.current = null;
        pending.reject(new EngineJobError(message.code, message.message));
      }
    };
    worker.onerror = (event) => {
      const pending = pendingDetectorRef.current;
      pendingDetectorRef.current = null;
      worker.terminate();
      detectorWorkerRef.current = null;
      pending?.reject(new Error(event.message || '自动识别组件加载失败'));
    };
    detectorWorkerRef.current = worker;
    return worker;
  }, []);

  const runDetector = useCallback(
    (bitmap: DetectionBitmap, itemId: string): Promise<WatermarkCandidate[]> => {
      return new Promise((resolve, reject) => {
        const worker = ensureDetectorWorker();
        const jobId = makeId('detect');
        pendingDetectorRef.current = { jobId, resolve, reject, itemId };
        const data = bitmap.data.buffer as ArrayBuffer;
        worker.postMessage(
          {
            type: 'detect',
            jobId,
            imageData: data,
            width: bitmap.width,
            height: bitmap.height,
            modelUrl: assetUrl('models/watermark-detector-yolo26.onnx'),
            wasmBaseUrl: assetUrl('ort/'),
          },
          [data],
        );
      });
    },
    [ensureDetectorWorker],
  );

  const enqueueDetection = useCallback(
    (itemId: string, bitmap: DetectionBitmap) => {
      detectionDimsRef.current.set(itemId, { width: bitmap.width, height: bitmap.height });
      detectionChainRef.current = detectionChainRef.current
        .then(async () => {
          const item = itemsRef.current.find((candidate) => candidate.id === itemId);
          if (!item || item.detection !== 'running' || item.id !== itemId) return;
          try {
            const candidates = await runDetector(bitmap, itemId);
            const latest = itemsRef.current.find((candidate) => candidate.id === itemId);
            if (!latest || latest.detection !== 'running') return;
            applyDetectorResult(itemId, candidates, bitmap.width, bitmap.height);
          } catch {
            markDetectionError(itemId);
          }
        })
        .catch(() => {
          // Keep the queue alive; individual failures were handled above.
        });
    },
    [applyDetectorResult, markDetectionError, runDetector],
  );

  const removeItem = useCallback(
    (id: string) => {
      if (batchRunningRef.current) {
        toast('批量处理中，请先取消或等待完成。', 'warning');
        return;
      }
      if (processingIdsRef.current.has(id)) {
        toast('这张图片正在处理中，请稍候。', 'warning');
        return;
      }
      const item = itemsRef.current.find((candidate) => candidate.id === id);
      if (!item) return;
      releaseResultUrls(item);
      URL.revokeObjectURL(item.blobUrl);
      URL.revokeObjectURL(item.thumbUrl);
      detectionDimsRef.current.delete(id);
      const oldIndex = itemsRef.current.findIndex((candidate) => candidate.id === id);
      const remaining = itemsRef.current.filter((candidate) => candidate.id !== id);
      commitItems(() => remaining);
      const prunedHistory = historyRef.current
        .map((entry) => ({
          ...entry,
          previous: entry.previous.filter((change) => change.id !== id),
        }))
        .filter((entry) => entry.previous.length > 0);
      historyRef.current = prunedHistory;
      setHistoryState(prunedHistory);
      if (currentIdRef.current === id) {
        const next = remaining[Math.min(oldIndex, remaining.length - 1)] ?? remaining[0] ?? null;
        const nextId = next?.id ?? null;
        currentIdRef.current = nextId;
        setCurrentIdState(nextId);
        changeView('edit');
      }
    },
    [changeView, commitItems, toast],
  );

  const selectItem = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((candidate) => candidate.id === id);
      if (!item) return;
      currentIdRef.current = id;
      setCurrentIdState(id);
      changeView(item.result ? 'compare' : 'edit');
    },
    [changeView],
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      if (batchRunningRef.current) {
        toast('批量处理中，请先取消或等待完成后再添加图片。', 'warning');
        return;
      }
      const wasEmpty = itemsRef.current.length === 0;
      setImportingCount((count) => count + files.length);
      let added = 0;
      for (const file of files) {
        try {
          const validation = await validateImageFile(file);
          if (!validation.ok) {
            toast(`${file.name || '这个文件'}：${validation.message}`, 'error');
            continue;
          }
          const prepared = await prepareImport(file, validation.format);
          const id = makeId('img');
          const safeName = file.name && file.name.trim()
            ? file.name
            : `粘贴图片-${added + 1}.${validation.format === 'jpeg' ? 'jpg' : 'png'}`;
          const item: ImageItem = {
            id,
            name: safeName,
            file,
            blobUrl: URL.createObjectURL(file),
            thumbUrl: URL.createObjectURL(prepared.thumbnail),
            width: prepared.width,
            height: prepared.height,
            format: validation.format,
            selections: [],
            selectionVersion: 0,
            checked: true,
            detection: 'running',
            detectionMessage: '正在自动识别疑似水印…',
            autoSelectionCount: 0,
          };
          commitItems((previous) => [...previous, item]);
          if (!currentIdRef.current) {
            currentIdRef.current = id;
            setCurrentIdState(id);
            changeView('edit');
          }
          enqueueDetection(id, prepared.detection);
          added += 1;
        } catch (error) {
          toast(`${file.name || '这个文件'}：${friendlyImportError(error)}`, 'error');
        } finally {
          setImportingCount((count) => Math.max(0, count - 1));
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (added > 0) {
        if (wasEmpty) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        toast(added === 1 ? '已添加图片，全部处理只在你的浏览器内进行。' : `已添加 ${added} 张图片，全部处理只在你的浏览器内进行。`, 'success');
      }
    },
    [changeView, commitItems, enqueueDetection, toast],
  );

  const toggleChecked = useCallback(
    (id: string, checked: boolean) => {
      commitItems((previous) =>
        previous.map((item) => (item.id === id ? { ...item, checked } : item)),
      );
    },
    [commitItems],
  );

  const setAllChecked = useCallback(
    (checked: boolean) => {
      commitItems((previous) => previous.map((item) => ({ ...item, checked })));
    },
    [commitItems],
  );

  const addRect = useCallback(
    (x: number, y: number, width: number, height: number) => {
      const current = itemsRef.current.find((item) => item.id === currentIdRef.current);
      if (!current) return;
      const shape = createRect(x, y, width, height, 'manual');
      commitSelectionChanges(
        [{ id: current.id, selections: [...current.selections, shape] }],
        '添加框选',
      );
    },
    [commitSelectionChanges],
  );

  const addStroke = useCallback(
    (points: Point[], radius: number) => {
      const current = itemsRef.current.find((item) => item.id === currentIdRef.current);
      if (!current) return;
      const shape = createStroke(points, radius, 'manual');
      commitSelectionChanges(
        [{ id: current.id, selections: [...current.selections, shape] }],
        '添加画笔选区',
      );
    },
    [commitSelectionChanges],
  );

  const removeShape = useCallback(
    (shapeId: string) => {
      const current = itemsRef.current.find((item) => item.id === currentIdRef.current);
      if (!current) return;
      commitSelectionChanges(
        [
          {
            id: current.id,
            selections: current.selections.filter((shape) => shape.id !== shapeId),
          },
        ],
        '移除选区',
      );
    },
    [commitSelectionChanges],
  );

  const clearSelections = useCallback(() => {
    const current = itemsRef.current.find((item) => item.id === currentIdRef.current);
    if (!current) return;
    if (current.selections.length === 0) {
      toast('当前图片还没有选区。', 'info');
      return;
    }
    commitSelectionChanges([{ id: current.id, selections: [] }], '清空选区');
  }, [commitSelectionChanges, toast]);

  const undo = useCallback(() => {
    if (historyRef.current.length === 0) {
      toast('没有可撤销的操作。', 'info');
      return;
    }
    const entry = historyRef.current[historyRef.current.length - 1];
    const nextHistory = historyRef.current.slice(0, -1);
    historyRef.current = nextHistory;
    setHistoryState(nextHistory);
    const existing = new Set(itemsRef.current.map((item) => item.id));
    commitSelectionChanges(
      entry.previous.filter((change) => existing.has(change.id)),
      '',
      { recordHistory: false },
    );
  }, [commitSelectionChanges, toast]);

  const previewApply = useCallback(
    (scope: ApplyScope, overwrite: boolean): ApplyPreview => {
      const source = itemsRef.current.find((item) => item.id === currentIdRef.current);
      if (!source) return { totalTargets: 0, eligible: 0, skippedManual: 0 };
      const targets = itemsRef.current.filter(
        (item) => item.id !== source.id && (scope === 'all' || item.checked),
      );
      const skippedManual = targets.filter(
        (item) => hasManualSelection(item) && !overwrite,
      ).length;
      return {
        totalTargets: targets.length,
        eligible: targets.length - skippedManual,
        skippedManual,
      };
    },
    [],
  );

  const applySelections = useCallback(
    (scope: ApplyScope, overwrite: boolean): ApplyPreview => {
      const source = itemsRef.current.find((item) => item.id === currentIdRef.current);
      if (!source) return { totalTargets: 0, eligible: 0, skippedManual: 0 };
      if (source.selections.length === 0) {
        toast('请先在当前图片上框选或涂抹水印区域。', 'warning');
        return { totalTargets: 0, eligible: 0, skippedManual: 0 };
      }
      const targets = itemsRef.current.filter(
        (item) => item.id !== source.id && (scope === 'all' || item.checked),
      );
      const updates: Array<{ id: string; selections: SelectionShape[] }> = [];
      let skippedManual = 0;
      for (const target of targets) {
        if (hasManualSelection(target) && !overwrite) {
          skippedManual += 1;
          continue;
        }
        const mapped = mapSelections(
          source.selections,
          source.width,
          source.height,
          target.width,
          target.height,
        );
        updates.push({ id: target.id, selections: mapped });
      }
      commitSelectionChanges(
        updates,
        `将选区应用到 ${updates.length} 张图片`,
      );
      if (updates.length === 0) {
        toast(
          skippedManual > 0
            ? '没有应用：目标图片已有手动选区。可勾选“覆盖已有手动选区”后重试。'
            : '没有可应用的其他图片，请先添加图片或勾选目标。',
          'warning',
        );
      } else {
        toast(
          `已将选区应用到 ${updates.length} 张图片${skippedManual > 0 ? `，跳过 ${skippedManual} 张已有手动选区的图片` : ''}。不同宽高比可能偏移，请逐张预览微调；可撤销。`,
          'success',
        );
      }
      return {
        totalTargets: targets.length,
        eligible: updates.length,
        skippedManual,
      };
    },
    [commitSelectionChanges, toast],
  );

  const changeMode = useCallback(
    (next: RepairMode) => {
      if (next === modeRef.current) return;
      if (batchRunningRef.current || processingIdsRef.current.size > 0) {
        toast('正在处理图片，请等待完成或取消后再切换修复方式。', 'warning');
        return;
      }
      const hadResults = itemsRef.current.some((item) => !!item.result);
      modeRef.current = next;
      setModeState(next);
      const nextItems = itemsRef.current.map((item) => {
        releaseResultUrls(item);
        return {
          ...item,
          result: undefined,
          error: undefined,
          progress: undefined,
          progressStage: undefined,
        } satisfies ImageItem;
      });
      commitItems(() => nextItems);
      if (hadResults) changeView('edit');
      toast(
        hadResults
          ? `已切换到${formatModeName(next)}，旧结果已作废，请重新处理。`
          : `已切换到${formatModeName(next)}。`,
        'info',
      );
    },
    [changeView, commitItems, toast],
  );

  const runRepairWorker = useCallback(
    (params: {
      item: ImageItem;
      image: Uint8ClampedArray;
      mask: Uint8Array;
      mode: RepairMode;
      fromBatch: boolean;
      batchToken: number;
    }): Promise<Omit<Extract<EngineResponse, { type: 'repair-result' }>, 'type' | 'jobId'>> => {
      const worker = new Worker(new URL('../workers/repair.worker.ts', import.meta.url), {
        type: 'module',
      });
      const jobId = makeId('repair');
      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = () => {
          activeRepairJobsRef.current.delete(params.item.id);
        };
        const job: RepairJob = {
          worker,
          itemId: params.item.id,
          fromBatch: params.fromBatch,
          batchToken: params.batchToken,
          cancel: () => {
            if (settled) return;
            settled = true;
            worker.terminate();
            finish();
            reject(new CancelledError());
          },
        };
        activeRepairJobsRef.current.set(params.item.id, job);
        worker.onmessage = (event: MessageEvent<EngineResponse>) => {
          const message = event.data;
          if (message.jobId !== jobId || settled) return;
          if (message.type === 'progress') {
            if (currentIdRef.current === params.item.id || params.fromBatch) {
              commitItems((previous) =>
                previous.map((item) =>
                  item.id === params.item.id
                    ? {
                        ...item,
                        progress: message.progress,
                        progressStage: message.stage,
                      }
                    : item,
                ),
              );
            }
          } else if (message.type === 'repair-result') {
            settled = true;
            finish();
            resolve(message);
          } else if (message.type === 'error') {
            settled = true;
            finish();
            reject(new EngineJobError(message.code, message.message));
          }
        };
        worker.onerror = (event) => {
          if (settled) return;
          settled = true;
          worker.terminate();
          finish();
          reject(new Error(event.message || '修复组件加载失败'));
        };
        try {
          worker.postMessage(
            {
              type: 'repair',
              jobId,
              imageData: params.image.buffer as ArrayBuffer,
              width: params.item.width,
              height: params.item.height,
              mask: params.mask.buffer as ArrayBuffer,
              selections: params.item.selections,
              mode: params.mode,
              modelUrl: assetUrl('models/migan.onnx'),
              wasmBaseUrl: assetUrl('ort/'),
            },
            [params.image.buffer as ArrayBuffer, params.mask.buffer as ArrayBuffer],
          );
        } catch (error) {
          settled = true;
          finish();
          reject(error);
        }
      });
    },
    [commitItems],
  );

  const processItem = useCallback(
    async (
      id: string,
      options: { fromBatch?: boolean; batchToken?: number } = {},
    ): Promise<ProcessOutcome> => {
      const fromBatch = options.fromBatch === true;
      const batchToken = options.batchToken ?? batchTokenRef.current;
      const item = itemsRef.current.find((candidate) => candidate.id === id);
      if (!item) return 'skipped';
      if (processingIdsRef.current.has(id)) return 'skipped';
      if (item.selections.length === 0) return 'skipped';
      const modeAtStart = modeRef.current;
      const versionAtStart = item.selectionVersion;
      const selectionSnapshot = item.selections;
      const mask = rasterizeSelections(selectionSnapshot, item.width, item.height);
      if (countMask(mask) === 0) return 'skipped';

      updateProcessing((previous) => previous.add(id));
      if (item.id === currentIdRef.current) changeView('edit');
      commitItems((previous) =>
        previous.map((candidate) => {
          if (candidate.id !== id) return candidate;
          if (candidate.result) URL.revokeObjectURL(candidate.result.url);
          return {
            ...candidate,
            result: undefined,
            error: undefined,
            progress: 0.01,
            progressStage: '正在读取原图',
          } satisfies ImageItem;
        }),
      );

      try {
        let decoded;
        try {
          decoded = await decodeFileToImageData(item.file);
        } catch {
          throw new EngineJobError('UNKNOWN', '当前浏览器无法读取这张图片');
        }
        if (decoded.width !== item.width || decoded.height !== item.height) {
          throw new EngineJobError('UNKNOWN', '图片尺寸发生变化，请重新导入');
        }
        if (fromBatch && batchToken !== batchTokenRef.current) return 'cancelled';
        if (!itemsRef.current.some((candidate) => candidate.id === id)) return 'cancelled';
        if (itemsRef.current.find((candidate) => candidate.id === id)?.selectionVersion !== versionAtStart) {
          return 'cancelled';
        }
        const result = await runRepairWorker({
          item,
          image: decoded.data,
          mask,
          mode: modeAtStart,
          fromBatch,
          batchToken,
        });
        if (fromBatch && batchToken !== batchTokenRef.current) return 'cancelled';
        const latest = itemsRef.current.find((candidate) => candidate.id === id);
        if (
          !latest ||
          latest.selectionVersion !== versionAtStart ||
          latest.selections !== selectionSnapshot ||
          modeRef.current !== modeAtStart
        ) {
          return 'cancelled';
        }
        const png = await pixelsToPngBlob(
          new Uint8ClampedArray(result.imageData),
          item.width,
          item.height,
        );
        if (fromBatch && batchToken !== batchTokenRef.current) return 'cancelled';
        const latestAfterEncoding = itemsRef.current.find((candidate) => candidate.id === id);
        if (!latestAfterEncoding || latestAfterEncoding.selectionVersion !== versionAtStart) {
          return 'cancelled';
        }
        const url = URL.createObjectURL(png);
        commitItems((previous) =>
          previous.map((candidate) =>
            candidate.id === id && candidate.selectionVersion === versionAtStart
              ? {
                  ...candidate,
                  result: {
                    blob: png,
                    url,
                    mode: modeAtStart,
                    selectionVersion: versionAtStart,
                    durationMs: result.durationMs,
                    changedOutside: result.changedOutside,
                    changedInside: result.changedInside,
                  },
                  error: undefined,
                  progress: undefined,
                  progressStage: undefined,
                }
              : candidate,
          ),
        );
        if (!fromBatch && currentIdRef.current === id) changeView('compare');
        return 'success';
      } catch (error) {
        if (error instanceof CancelledError) return 'cancelled';
        if (fromBatch && batchToken !== batchTokenRef.current) return 'cancelled';
        commitItems((previous) =>
          previous.map((candidate) =>
            candidate.id === id
              ? {
                  ...candidate,
                  result: undefined,
                  error: friendlyRepairError(error, modeAtStart),
                  progress: undefined,
                  progressStage: undefined,
                }
              : candidate,
          ),
        );
        return 'failed';
      } finally {
        updateProcessing((previous) => {
          previous.delete(id);
          return previous;
        });
        activeRepairJobsRef.current.get(id)?.worker.terminate();
        activeRepairJobsRef.current.delete(id);
        commitItems((previous) =>
          previous.map((candidate) =>
            candidate.id === id
              ? { ...candidate, progress: undefined, progressStage: undefined }
              : candidate,
          ),
        );
      }
    },
    [changeView, commitItems, runRepairWorker, updateProcessing],
  );

  const processCurrent = useCallback(async (): Promise<ProcessOutcome> => {
    const id = currentIdRef.current;
    if (!id) return 'skipped';
    if (batchRunningRef.current) {
      toast('批量处理进行中，请先取消或等待完成。', 'warning');
      return 'skipped';
    }
    const item = itemsRef.current.find((candidate) => candidate.id === id);
    if (!item) return 'skipped';
    if (item.selections.length === 0) {
      toast('请先框选或涂抹要移除的水印区域。', 'warning');
      return 'skipped';
    }
    const outcome = await processItem(id);
    if (outcome === 'failed') {
      const failedItem = itemsRef.current.find((candidate) => candidate.id === id);
      toast(failedItem?.error ?? '处理失败，请重试。', 'error');
    } else if (outcome === 'success') {
      toast('修复完成，可以在右侧导出栏下载结果。', 'success');
    }
    return outcome;
  }, [processItem, toast]);

  const runBatch = useCallback(async (): Promise<void> => {
    if (batchRunningRef.current) return;
    if (processingIdsRef.current.size > 0) {
      toast('当前有图片正在处理，请等待完成后再批量处理。', 'warning');
      return;
    }
    const checked = itemsRef.current.filter((item) => item.checked);
    if (checked.length === 0) {
      toast('请先勾选要批量处理的图片。', 'warning');
      return;
    }
    const runnable = checked.filter((item) => item.selections.length > 0);
    if (runnable.length === 0) {
      toast('已勾选的图片还没有选区。请先框选或涂抹水印，或将选区应用到其他图片。', 'warning');
      return;
    }

    batchTokenRef.current += 1;
    const token = batchTokenRef.current;
    batchRunningRef.current = true;
    const stats = {
      total: checked.length,
      done: 0,
      failed: 0,
      skipped: checked.length - runnable.length,
    };
    batchStatsRef.current = stats;
    updateBatchState({ running: true, ...stats });
    changeView('edit');

    const queue = runnable.map((item) => item.id);
    let cursor = 0;
    const concurrency = Math.min(batchConcurrency(), queue.length);
    const worker = async () => {
      while (token === batchTokenRef.current) {
        const nextId = queue[cursor];
        cursor += 1;
        if (!nextId) return;
        const outcome = await processItem(nextId, { fromBatch: true, batchToken: token });
        if (token !== batchTokenRef.current) return;
        if (outcome === 'success') stats.done += 1;
        else if (outcome === 'failed') stats.failed += 1;
        else if (outcome === 'cancelled') return;
        else stats.skipped += 1;
        updateBatchState({ running: true, ...stats });
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (token !== batchTokenRef.current) return;
    batchRunningRef.current = false;
    updateBatchState({ running: false, ...stats, completed: true });
    const summary = `批量处理完成：成功 ${stats.done} 张${stats.failed > 0 ? `，失败 ${stats.failed} 张` : ''}${stats.skipped > 0 ? `，跳过 ${stats.skipped} 张（无选区）` : ''}。`;
    toast(summary, stats.failed > 0 ? 'warning' : 'success');
  }, [changeView, processItem, toast, updateBatchState]);

  const cancelBatch = useCallback(() => {
    if (!batchRunningRef.current) return;
    const token = batchTokenRef.current;
    batchTokenRef.current += 1;
    batchRunningRef.current = false;
    for (const job of activeRepairJobsRef.current.values()) {
      if (job.fromBatch && job.batchToken === token) job.cancel();
    }
    const stats = batchStatsRef.current ?? { total: 0, done: 0, failed: 0, skipped: 0 };
    updateBatchState({ running: false, ...stats, cancelled: true });
    toast('已取消剩余批量任务。已生成的结果仍保留。', 'info');
  }, [toast, updateBatchState]);

  const summary = useCallback(
    (): ExportSummary => summarizeExport(itemsRef.current, modeRef.current),
    [],
  );

  const downloadCurrent = useCallback(async () => {
    if (isExportingSingle) return;
    const item = itemsRef.current.find((candidate) => candidate.id === currentIdRef.current);
    if (!item || !isResultFresh(item, modeRef.current)) {
      toast('当前图片还没有可下载的修复结果，请先处理。', 'warning');
      return;
    }
    setIsExportingSingle(true);
    try {
      const blob = await encodeItemResult(item, settingsRef.current);
      const name = exportFilename(item, settingsRef.current.format);
      triggerDownload(blob, name);
      toast(`已开始下载：${name}`, 'success');
    } catch (error) {
      toast(`下载失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setIsExportingSingle(false);
    }
  }, [isExportingSingle, toast]);

  const downloadZip = useCallback(
    async (onProgress?: (finished: number, total: number) => void): Promise<ZipBuildResult> => {
      const result = await buildZip(
        itemsRef.current,
        modeRef.current,
        settingsRef.current,
        onProgress,
      );
      if (result.blob) {
        const now = new Date();
        const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
        triggerDownload(result.blob, `去水印tool-${stamp}.zip`);
      }
      return result;
    },
    [],
  );

  useEffect(() => {
    return () => {
      detectorWorkerRef.current?.terminate();
      detectorWorkerRef.current = null;
      for (const job of activeRepairJobsRef.current.values()) job.worker.terminate();
      activeRepairJobsRef.current.clear();
      for (const item of itemsRef.current) {
        releaseResultUrls(item);
        URL.revokeObjectURL(item.blobUrl);
        URL.revokeObjectURL(item.thumbUrl);
      }
    };
    // Only on unmount; ref containers intentionally stay stable for the
    // lifetime of the workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = items.find((item) => item.id === currentId) ?? null;
  const locked = batch?.running === true || processingIds.size > 0;
  const canUndo = history.length > 0 && !locked;

  return {
    items,
    current,
    currentId,
    mode,
    history,
    canUndo,
    view,
    tool,
    brushSize,
    settings,
    processingIds,
    batch,
    importingCount,
    toasts,
    isExportingSingle,
    locked,
    isBatchRunning: batch?.running === true,
    changeView,
    changeTool,
    changeBrushSize,
    changeSettings,
    setTool: changeTool,
    setBrushSize: changeBrushSize,
    setMode: changeMode,
    toggleChecked,
    setAllChecked,
    addFiles,
    removeItem,
    selectItem,
    addRect,
    addStroke,
    removeShape,
    clearSelections,
    undo,
    previewApply,
    applySelections,
    processCurrent,
    processItem,
    runBatch,
    cancelBatch,
    summary,
    downloadCurrent,
    downloadZip,
    dismissToast,
    toast,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
