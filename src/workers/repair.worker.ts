import { refineAutoMask } from '../lib/strokeMask';
import { inpaintFast } from '../lib/fastInpaint';
import { inpaintMigan } from '../lib/miganInpaint';
import type { EngineErrorCode, EngineResponse, RepairRequest } from '../lib/engineProtocol';
import { createLocalSession, ort } from './ortRuntime';

interface WorkerScope {
  onmessage: ((event: MessageEvent<RepairRequest>) => void) | null;
  postMessage(message: EngineResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

function classifyError(error: unknown): EngineErrorCode {
  const message = error instanceof Error ? error.message : String(error);
  if (/out of memory|allocation failed|cannot allocate|memory/i.test(message)) return 'OUT_OF_MEMORY';
  if (/模型|fetch|network|wasm|session/i.test(message)) return 'MODEL_LOAD_FAILED';
  return 'UNKNOWN';
}

async function handle(request: RepairRequest): Promise<void> {
  const { jobId, width, height, mode } = request;
  const started = performance.now();
  const post = (response: EngineResponse, transfer?: Transferable[]) => {
    scope.postMessage(response, transfer);
  };
  try {
    const image = new Uint8ClampedArray(request.imageData);
    const mask = new Uint8Array(request.mask);
    if (image.length !== width * height * 4 || mask.length !== width * height) {
      throw new Error('图片与选区尺寸不匹配');
    }
    post({ type: 'progress', jobId, progress: 0.05, stage: '正在读取原图' });
    let outcome;
    if (mode === 'fast') {
      post({ type: 'progress', jobId, progress: 0.25, stage: '正在扩散修复' });
      // Yield once so progress can reach the UI before synchronous processing.
      await new Promise((resolve) => setTimeout(resolve, 0));
      outcome = inpaintFast(image, width, height, mask);
    } else {
      post({ type: 'progress', jobId, progress: 0.08, stage: '正在加载本机纹理模型' });
      const session = await createLocalSession(request.modelUrl, request.wasmBaseUrl);
      post({ type: 'progress', jobId, progress: 0.2, stage: '正在本机重建选区' });
      const weights = refineAutoMask(image, width, height, request.selections, mask);
      outcome = await inpaintMigan(
        image,
        width,
        height,
        mask,
        session,
        ort,
        (progress, stage) => post({ type: 'progress', jobId, progress, stage }),
        weights,
      );
      await session.release?.();
    }
    post(
      {
        type: 'repair-result',
        jobId,
        imageData: outcome.data.buffer as ArrayBuffer,
        durationMs: Math.round(performance.now() - started),
        changedInside: outcome.changedInside,
        changedOutside: outcome.changedOutside,
      },
      [outcome.data.buffer as ArrayBuffer],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    post({ type: 'error', jobId, code: classifyError(error), message });
  }
}

scope.onmessage = (event) => {
  void handle(event.data);
};
