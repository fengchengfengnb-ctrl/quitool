export interface RepairOutcome {
  data: Uint8ClampedArray;
  /** Number of changed RGBA channel values strictly inside the mask. */
  changedInside: number;
  /** Must always be zero: pixels outside the selection are never touched. */
  changedOutside: number;
}

export interface RepairProgress {
  progress: number;
  stage: string;
}
