import type { RepairMode, SelectionShape } from '../types';
import type { WatermarkCandidate } from './detection';

export type EngineErrorCode =
  | 'MODEL_LOAD_FAILED'
  | 'OUT_OF_MEMORY'
  | 'INVALID_INPUT'
  | 'UNKNOWN';

export interface DetectRequest {
  type: 'detect';
  jobId: string;
  imageData: ArrayBuffer;
  width: number;
  height: number;
  modelUrl: string;
  wasmBaseUrl: string;
}

export interface RepairRequest {
  type: 'repair';
  jobId: string;
  imageData: ArrayBuffer;
  width: number;
  height: number;
  mask: ArrayBuffer;
  selections: SelectionShape[];
  mode: RepairMode;
  modelUrl: string;
  wasmBaseUrl: string;
}

export type EngineRequest = DetectRequest | RepairRequest;

export type EngineResponse =
  | { type: 'progress'; jobId: string; progress: number; stage: string }
  | { type: 'detect-result'; jobId: string; candidates: WatermarkCandidate[] }
  | {
      type: 'repair-result';
      jobId: string;
      imageData: ArrayBuffer;
      durationMs: number;
      changedInside: number;
      changedOutside: number;
    }
  | { type: 'error'; jobId: string; code: EngineErrorCode; message: string };

