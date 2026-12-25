export type RepairMode = 'fast' | 'fine';
export type ExportFormat = 'original' | 'jpg' | 'png';
export type ItemFormat = 'jpeg' | 'png';
export type DetectionState = 'idle' | 'running' | 'done' | 'error';
export type Status = 'needs-confirmation' | 'pending' | 'processing' | 'done' | 'failed';

export interface Point {
  x: number;
  y: number;
}

interface SelectionBase {
  id: string;
  origin: 'auto' | 'manual';
}

export interface RectSelection extends SelectionBase {
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StrokeSelection extends SelectionBase {
  type: 'stroke';
  points: Point[];
  radius: number;
}

export type SelectionShape = RectSelection | StrokeSelection;

export interface ResultInfo {
  /** Lossless full-size result. It is only reused when the selection and mode are still current. */
  blob: Blob;
  url: string;
  mode: RepairMode;
  selectionVersion: number;
  durationMs: number;
  changedOutside: number;
  changedInside: number;
}

export interface ImageItem {
  id: string;
  name: string;
  file: File;
  blobUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  format: ItemFormat;
  selections: SelectionShape[];
  selectionVersion: number;
  checked: boolean;
  detection: DetectionState;
  detectionMessage: string;
  autoSelectionCount: number;
  result?: ResultInfo;
  error?: string;
  progress?: number;
  progressStage?: string;
}

export interface HistoryEntry {
  label: string;
  previous: Array<{ id: string; selections: SelectionShape[] }>;
}

export interface ExportSettings {
  format: ExportFormat;
  quality: number;
  background: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
}

