declare const __DEV__: boolean;
type SyncStage = 'decode' | 'resize' | 'boxes' | 'ctc';
type Stage = SyncStage | 'reader' | 'separation' | 'scan' | 'download' | 'ocr' | 'detector' | 'recognizer';

// Stage totals overlap across workers. Only elapsedMs measures the whole request.
export class ScorecardTimings {
  pipeline?: {
    downloads: number; initial: number; maxWorkers: number; peakWorkers: number;
    peakBufferedBytes: number; selected: number; samples: { workers: number; cardsPerSecond: number }[];
  };
  private readonly start = performance.now();
  private readonly stages: Partial<Record<Stage, { calls: number; totalMs: number }>> = {};

  private record(stage: Stage, start: number) {
    const entry = this.stages[stage] ??= { calls: 0, totalMs: 0 };
    entry.calls++;
    entry.totalMs += performance.now() - start;
  }

  measureSync<T>(stage: SyncStage, work: () => T): T {
    const start = performance.now();
    try {
      return work();
    } finally {
      this.record(stage, start);
    }
  }

  async measure<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await work();
    } finally {
      this.record(stage, start);
    }
  }

  report() {
    if (!__DEV__ || process.env.EXPO_PUBLIC_OCR_TIMINGS !== '1') return;
    console.log('[Scorecard OCR]', { elapsedMs: Math.round(performance.now() - this.start), pipeline: this.pipeline, ...this.stages });
  }
}
