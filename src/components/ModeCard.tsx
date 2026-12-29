import { LoaderCircle, LockKeyhole } from 'lucide-react';
import type { RepairMode } from '../types';
import { RepairModeSwitch } from './RepairModeSwitch';

interface ModeCardProps {
  mode: RepairMode;
  locked: boolean;
  isProcessing: boolean;
  hasSelection: boolean;
  onProcess: () => void;
  onChangeMode: (mode: RepairMode) => void;
}

export function ModeCard({
  mode, locked, isProcessing, hasSelection, onProcess, onChangeMode,
}: ModeCardProps) {
  return (
    <section className="mode-card card" aria-labelledby="mode-card-title">
      <div className="section-head">
        <h3 id="mode-card-title">修复方式</h3>
        <span className="mini-badge">
          <LockKeyhole size={13} />
          本机
        </span>
      </div>
      <RepairModeSwitch mode={mode} busy={locked} confirm={onChangeMode} />
      <div id="mode-description" role="status" data-testid="mode-description">
        <div key={mode}>
          {mode === 'fast'
            ? '适合纯色、天空和渐变背景。'
            : '适合石板、草地、建筑等复杂纹理，首次使用需加载约 30 MB 本机 AI 模型。'}
        </div>
      </div>
      <button
        type="button"
        className="button primary process-button"
        data-testid="repair-button"
        disabled={locked || !hasSelection}
        aria-busy={isProcessing}
        onClick={onProcess}
        title={hasSelection ? '只在本机处理当前图片' : '请先框选或涂抹水印区域'}
      >
        {isProcessing && <LoaderCircle size={17} className="spin" />}
        {isProcessing ? '修复中…' : mode === 'fine' ? '精细修复' : '快速修复'}
      </button>
    </section>
  );
}
