import { Info, LockKeyhole, Sparkles, Zap } from 'lucide-react';
import type { RepairMode } from '../types';

interface ModeCardProps {
  mode: RepairMode;
  locked: boolean;
  onChangeMode: (mode: RepairMode) => void;
}

export function ModeCard({ mode, locked, onChangeMode }: ModeCardProps) {
  return (
    <section className="mode-card card" aria-labelledby="mode-card-title">
      <div className="section-head compact">
        <div>
          <h3 id="mode-card-title">修复方式</h3>
          <p>两种方式都在本机处理，按画面选择即可。</p>
        </div>
        <span className="mini-badge">
          <LockKeyhole size={12} />
          本机
        </span>
      </div>

      <div className="mode-options" role="radiogroup" aria-label="修复方式">
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'fast'}
          className={`mode-option ${mode === 'fast' ? 'selected' : ''}`}
          onClick={() => onChangeMode('fast')}
          disabled={locked}
          data-testid="mode-fast"
        >
          <span className="mode-icon fast">
            <Zap size={20} fill="currentColor" />
          </span>
          <span className="mode-copy">
            <span className="mode-name">
              快速
              <small>秒级</small>
            </span>
            <span className="mode-desc">纯色、渐变和简单背景 · 轻量扩散修复</span>
          </span>
          <span className="radio-mark" aria-hidden="true" />
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={mode === 'fine'}
          className={`mode-option ${mode === 'fine' ? 'selected' : ''}`}
          onClick={() => onChangeMode('fine')}
          disabled={locked}
          data-testid="mode-fine"
        >
          <span className="mode-icon fine">
            <Sparkles size={20} />
          </span>
          <span className="mode-copy">
            <span className="mode-name">
              精细
              <small>本机 AI</small>
            </span>
            <span className="mode-desc">石板路、地面反光、复杂纹理 · 纹理重建</span>
          </span>
          <span className="radio-mark" aria-hidden="true" />
        </button>
      </div>

      <p className="card-note">
        <Info size={14} />
        <span>精细模式首次使用会加载约 30 MB 的本机纹理模型。切换修复方式后，旧结果会作废。</span>
      </p>
    </section>
  );
}

