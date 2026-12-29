import { ImagePlus, LoaderCircle } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { ApplyDialog } from './components/ApplyDialog';
import { EditorPanel } from './components/EditorPanel';
import { EmptyState } from './components/EmptyState';
import { ExportCard } from './components/ExportCard';
import { ExportDialog } from './components/ExportDialog';
import { Header } from './components/Header';
import { InfoDialog } from './components/InfoDialog';
import { ModeCard } from './components/ModeCard';
import { QueueCard } from './components/QueueCard';
import { Toasts } from './components/Toasts';
import { useWorkspace } from './hooks/useWorkspace';
import { isResultFresh } from './lib/export';

function hasFilePayload(event: DragEvent<HTMLDivElement>): boolean {
  return Array.from(event.dataTransfer.types || []).includes('Files');
}

export default function App() {
  const {
    items,
    current,
    currentId,
    mode,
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
    isBatchRunning,
    changeView,
    changeTool,
    changeBrushSize,
    changeSettings,
    setMode,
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
  } = useWorkspace();

  const [applyOpen, setApplyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const hadItemsRef = useRef(false);

  const exportSummary = summary();
  const hasItems = items.length > 0;
  const currentHasFreshResult = current ? isResultFresh(current, mode) : false;
  const hasJpegOutput =
    settings.format === 'jpg' ||
    (settings.format === 'original' && items.some((item) => item.format === 'jpeg'));

  const chooseFiles = useCallback(() => {
    if (importingCount > 0) return;
    fileInputRef.current?.click();
  }, [importingCount]);

  const handleFileInput = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      void addFiles(files);
    },
    [addFiles],
  );

  useEffect(() => {
    if (hasItems && !hadItemsRef.current) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
    hadItemsRef.current = hasItems;
  }, [hasItems]);

  const handleDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasFilePayload(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      const files = Array.from(event.dataTransfer.files ?? []);
      if (files.length > 0) void addFiles(files);
    },
    [addFiles],
  );

  useEffect(() => {
    const handler = (event: ClipboardEvent) => {
      if (applyOpen || exportOpen || infoOpen) return;
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      void addFiles(files);
    };
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, [addFiles, applyOpen, exportOpen, infoOpen]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (document.querySelector('.modal-backdrop')) return;
      event.preventDefault();
      if (canUndo) undo();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [canUndo, undo]);

  const retryItem = useCallback(
    async (id: string) => {
      if (locked) {
        toast('正在处理其他图片，请等待完成后再重试。', 'warning');
        return;
      }
      const item = items.find((candidate) => candidate.id === id);
      if (!item) return;
      selectItem(id);
      const outcome = await processItem(id);
      if (outcome === 'failed') {
        toast('重试仍未成功，请查看卡片上的具体原因。', 'error');
      } else if (outcome === 'success') {
        toast('重试成功，已生成修复结果。', 'success');
      }
    },
    [items, locked, processItem, selectItem, toast],
  );

  const retryFailed = useCallback(async () => {
    if (locked) {
      toast('正在处理图片，请等待完成后再重试。', 'warning');
      return;
    }
    const failedIds = items.filter((item) => item.error).map((item) => item.id);
    if (failedIds.length === 0) return;
    let succeeded = 0;
    let stillFailed = 0;
    for (const id of failedIds) {
      const outcome = await processItem(id);
      if (outcome === 'success') succeeded += 1;
      else if (outcome === 'failed') stillFailed += 1;
    }
    toast(
      stillFailed > 0
        ? `重试结束：成功 ${succeeded} 张，仍有 ${stillFailed} 张失败。`
        : `已重试成功 ${succeeded} 张图片。`,
      stillFailed > 0 ? 'warning' : 'success',
    );
  }, [items, locked, processItem, toast]);

  const handleOpenApply = useCallback(() => {
    if (!current || current.selections.length === 0) return;
    setApplyOpen(true);
  }, [current]);

  const handleOpenExport = useCallback(() => {
    if (exportSummary.success === 0) return;
    setExportOpen(true);
  }, [exportSummary.success]);

  const editorLockedTools = locked;

  return (
    <div
      className="app"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Header
        hasItems={hasItems}
        importingCount={importingCount}
        onChoose={chooseFiles}
        onOpenInfo={() => setInfoOpen(true)}
      />

      <input
        ref={fileInputRef}
        type="file"
        className="file-input-hidden"
        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
        multiple
        onChange={handleFileInput}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="file-input"
      />

      {!hasItems ? (
        <EmptyState importingCount={importingCount} onChoose={chooseFiles} />
      ) : current ? (
        <main className="workspace">
          <div className="workspace-main">
            <EditorPanel
              key={current.id}
              item={current}
              mode={mode}
              view={view}
              tool={tool}
              brushSize={brushSize}
              locked={editorLockedTools}
              isProcessing={processingIds.has(current.id)}
              canUndo={canUndo}
              onChangeView={changeView}
              onChangeTool={changeTool}
              onChangeBrushSize={changeBrushSize}
              onUndo={undo}
              onClear={clearSelections}
              onRemoveShape={removeShape}
              onCreateRect={addRect}
              onCreateStroke={addStroke}
              onProcess={() => void processCurrent()}
              onChangeMode={setMode}
            />

            <QueueCard
              items={items}
              currentId={currentId}
              mode={mode}
              processingIds={processingIds}
              batch={batch}
              locked={locked}
              onSelect={selectItem}
              onToggleChecked={toggleChecked}
              onSetAllChecked={setAllChecked}
              onRemove={removeItem}
              onOpenApply={handleOpenApply}
              onRunBatch={() => void runBatch()}
              onCancelBatch={cancelBatch}
              onRetry={(id) => void retryItem(id)}
              onRetryFailed={() => void retryFailed()}
              currentHasSelection={current.selections.length > 0}
            />
          </div>

          <aside className="workspace-side" aria-label="修复与导出设置">
            <ModeCard
              mode={mode}
              locked={locked}
              isProcessing={processingIds.has(current.id)}
              hasSelection={current.selections.length > 0}
              onProcess={() => void processCurrent()}
              onChangeMode={setMode}
            />

            <ExportCard
              settings={settings}
              summary={exportSummary}
              items={items}
              isBatchRunning={isBatchRunning || processingIds.size > 0}
              isExportingSingle={isExportingSingle}
              canDownloadCurrent={currentHasFreshResult}
              onChangeSettings={changeSettings}
              onDownloadCurrent={() => void downloadCurrent()}
              onOpenExport={handleOpenExport}
            />
          </aside>
        </main>
      ) : (
        <main className="workspace-loading">
          <LoaderCircle size={22} className="spin" />
          <span>正在准备图片…</span>
        </main>
      )}

      <footer className="site-footer">
        <span>去水印tool</span>
        <span>图片只在本机处理 · 本站不会保存你的图片、选区或结果</span>
        <span>V1</span>
      </footer>

      {isDragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card">
            <span>
              <ImagePlus size={27} />
            </span>
            <strong>松手即可添加图片</strong>
            <small>图片只在本机处理，不会上传</small>
          </div>
        </div>
      )}

      <ApplyDialog
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        source={current}
        items={items}
        previewApply={previewApply}
        onApply={applySelections}
      />
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        summary={exportSummary}
        settings={settings}
        hasJpegOutput={hasJpegOutput}
        onConfirm={downloadZip}
        onToast={toast}
      />
      <InfoDialog open={infoOpen} onClose={() => setInfoOpen(false)} />
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
