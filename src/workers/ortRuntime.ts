import * as ort from 'onnxruntime-web/wasm';
import type { InferenceSession } from 'onnxruntime-web/wasm';

let configuredWasmBase = '';

function configureOrt(wasmBaseUrl: string): void {
  if (configuredWasmBase === wasmBaseUrl) return;
  const base = wasmBaseUrl.endsWith('/') ? wasmBaseUrl : `${wasmBaseUrl}/`;
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';
  configuredWasmBase = wasmBaseUrl;
}

export async function createLocalSession(
  modelUrl: string,
  wasmBaseUrl: string,
): Promise<InferenceSession> {
  configureOrt(wasmBaseUrl);
  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new Error(`模型资源请求失败（${response.status}）`);
  }
  const model = await response.arrayBuffer();
  return ort.InferenceSession.create(model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
}

export type { InferenceSession } from 'onnxruntime-web/wasm';
export { ort };
