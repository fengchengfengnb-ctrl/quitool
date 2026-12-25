import type { InferenceSession } from 'onnxruntime-web/wasm';
import {
  DETECTOR_INPUT_SIZE,
  cornerCrops,
  decodeDetectorOutput,
  mapDetectionToImage,
  nonMaximumSuppression,
  prepareCornerInput,
  type WatermarkCandidate,
} from '../lib/detection';
import type { DetectRequest } from '../lib/engineProtocol';
import { createLocalSession, ort } from './ortRuntime';

interface WorkerScope {
  onmessage: ((event: MessageEvent<DetectRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
let session: InferenceSession | null = null;
let sessionKey = '';

async function ensureSession(request: DetectRequest): Promise<InferenceSession> {
  const key = `${request.modelUrl}|${request.wasmBaseUrl}`;
  if (session && sessionKey === key) return session;
  session = await createLocalSession(request.modelUrl, request.wasmBaseUrl);
  sessionKey = key;
  return session;
}

async function handle(request: DetectRequest): Promise<void> {
  const { jobId, width, height } = request;
  try {
    const model = await ensureSession(request);
    const rgba = new Uint8ClampedArray(request.imageData);
    const allCandidates: WatermarkCandidate[] = [];
    const crops = cornerCrops(width, height);
    for (let index = 0; index < crops.length; index += 1) {
      const prepared = prepareCornerInput(rgba, width, height, crops[index], DETECTOR_INPUT_SIZE);
      const tensor = new ort.Tensor(
        'float32',
        prepared.input,
        [1, 3, DETECTOR_INPUT_SIZE, DETECTOR_INPUT_SIZE],
      );
      const result = await model.run({ [model.inputNames[0]]: tensor });
      const output = result[model.outputNames[0]];
      if (!output) throw new Error('检测模型没有返回结果');
      const detections = decodeDetectorOutput(output.data as Float32Array, output.dims);
      for (const detection of detections) {
        const candidate = mapDetectionToImage(detection, prepared, width, height);
        if (candidate) allCandidates.push(candidate);
      }
      scope.postMessage({
        type: 'progress',
        jobId,
        progress: (index + 1) / crops.length,
        stage: '正在自动识别',
      });
    }
    scope.postMessage({
      type: 'detect-result',
      jobId,
      candidates: nonMaximumSuppression(allCandidates),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({
      type: 'error',
      jobId,
      code: /out of memory|allocation/i.test(message) ? 'OUT_OF_MEMORY' : 'MODEL_LOAD_FAILED',
      message,
    });
  }
}

scope.onmessage = (event) => {
  void handle(event.data);
};
