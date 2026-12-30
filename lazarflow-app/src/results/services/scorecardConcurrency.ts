const MiB = 1024 * 1024;
export const MAX_CROP_BYTES = 4 * MiB;

// Physical RAM and Android's heap limit are ceilings, not current free memory.
// Reserve space for each outstanding response before starting a download.
export function scanLimits(ram?: number | null, heap?: number, cores?: number) {
  const gib = (ram || 0) / (1024 * MiB);
  const small = (gib > 0 && gib < 3.5) || (heap && heap <= 192 * MiB);
  const large = gib >= 7 && (!heap || heap >= 384 * MiB);
  const downloads = small || !gib ? 4 : large ? 12 : 8;
  let maxWorkers = small || !gib ? 2 : large ? 4 : 3;
  if (cores && cores > 0) maxWorkers = Math.min(maxWorkers, Math.max(1, Math.floor(cores / 2)));
  if (heap && heap <= 128 * MiB) maxWorkers = 1;
  return {
    downloads, maxWorkers, initial: Math.min(maxWorkers, small ? 1 : 2),
    bufferBytes: downloads * MAX_CROP_BYTES,
  };
}

export type ScanLimits = ReturnType<typeof scanLimits>;

// Compare equal-sized windows of completed work. Only use jobs that started
// at the current setting, with a backlog, so a network stall can't win a trial.
export class WorkerTuner {
  workers: number;
  best: number;
  readonly samples: { workers: number; cardsPerSecond: number }[] = [];
  private total = 0;
  private count = 0;
  private bestRate = 0;
  private settled = false;

  constructor(private limits: ScanLimits, saved?: number) {
    this.workers = this.best = saved && Number.isInteger(saved) && saved > 0 && saved <= limits.maxWorkers
      ? saved : limits.initial;
  }

  record(startWorkers: number, duration: number, remaining: number, backlog: boolean) {
    if (startWorkers !== this.workers || !backlog || duration <= 0) return;
    this.total += duration;
    if (++this.count < 4) return;
    // Service time includes CPU contention with the other active readers.
    const rate = 1000 * this.workers * this.count / this.total;
    this.samples.push({ workers: this.workers, cardsPerSecond: Math.round(rate * 100) / 100 });
    this.count = this.total = 0;
    if (this.workers !== this.best) {
      if (rate < this.bestRate * 1.05) {
        this.workers = this.best;
        this.settled = true;
        return;
      }
      if (this.workers < this.best) this.settled = true;
      this.best = this.workers;
    } else if (this.bestRate && rate < this.bestRate * 0.75 && this.workers > 1) {
      this.backOff();
      return;
    }
    this.bestRate = rate;
    if (this.settled || remaining < 4 + this.workers) return;
    if (this.workers < this.limits.maxWorkers) this.workers++;
    else if (this.samples.length === 1 && this.workers > 1) this.workers--;
  }

  backOff() {
    this.workers = this.best = Math.max(1, this.workers - 1);
    this.count = this.total = this.bestRate = 0;
    this.settled = true;
  }
}
