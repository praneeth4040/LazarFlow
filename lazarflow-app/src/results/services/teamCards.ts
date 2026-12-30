import { MAX_CROP_BYTES, scanLimits, WorkerTuner, type ScanLimits } from './scorecardConcurrency';
import { readCard, type Inference, type Reading } from './scorecardReader';
import type { ScorecardTimings } from './scorecardTimings';
import type { ExtractedAIResult } from '../types';

export interface SeparatedCards {
  cell_request_id?: string;
  cards: { position: number; urls: string[] }[];
}

export async function prepareScan(
  loadReader: () => Promise<Inference>,
  separate: () => Promise<SeparatedCards>,
  cache: { current: { key: string; batch: SeparatedCards } | null },
  key: string,
  timings?: ScorecardTimings,
) {
  const cached = cache.current?.key === key ? cache.current.batch : undefined;
  // Wait for both before permitting a retry. Preserve a successful upload
  // even if the native reader failed to initialize.
  const [reader, cards] = await Promise.allSettled([
    timings ? timings.measure('reader', loadReader) : loadReader(),
    cached ?? (timings ? timings.measure('separation', separate) : separate()),
  ]);
  if (cards.status === 'rejected') throw cards.reason;
  if (!cards.value?.cards?.length) throw new Error('No team cards were found.');
  cache.current = { key, batch: cards.value };
  if (reader.status === 'rejected') throw reader.reason;
  return { batch: cards.value, infer: reader.value };
}

export async function downloadCard(url: string) {
  if (!url.startsWith('https://')) throw new Error('Invalid team card URL.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    // Public separator URLs must never receive the API client's bearer token.
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('Could not download a team card.');
    if (Number(response.headers?.get('content-length')) > MAX_CROP_BYTES) {
      controller.abort();
      throw new Error('The team card is too large.');
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_CROP_BYTES) throw new Error('The team card is too large.');
    return bytes;
  } finally {
    clearTimeout(timeout);
  }
}

interface ScanOptions {
  limits: ScanLimits;
  saved?: number;
  remember?: (workers: number) => void;
}

export async function scanCards(
  batch: SeparatedCards,
  infer: Inference,
  progress: (percent: number) => void,
  read?: (url: string) => Promise<Reading>,
  timings?: ScorecardTimings,
  options: ScanOptions = { limits: scanLimits() },
): Promise<ExtractedAIResult[]> {
  const urls = batch.cards.flatMap(card => card.urls);
  const readings: (Reading | undefined)[] = new Array(urls.length);
  const errors: string[] = [];
  const run: Inference = timings
    ? (model, ...args) => timings.measure(model, () => infer(model, ...args))
    : infer;

  const { limits } = options;
  const tuner = new WorkerTuner(limits, options.saved);
  const initial = tuner.workers;
  const ready: { index: number; bytes: Uint8Array }[] = [];
  let next = 0, completed = 0, downloading = 0, active = 0, buffered = 0;
  let peakWorkers = 0, peakBufferedBytes = 0;
  const update = () => progress(Math.floor(100 * completed / Math.max(1, urls.length)));
  function fail(index: number, error: unknown) {
    if (error instanceof Error) errors[index] = error.message;
    completed++;
    update();
  }

  // Refill both queues on every completion. A slow download never blocks a
  // ready card, and a downloaded image consumes only its actual encoded size.
  update();
  await new Promise<void>((resolve, reject) => {
    async function fetchCard(index: number) {
      downloading++;
      try {
        const fetchBytes = () => downloadCard(urls[index]);
        const bytes = read ? new Uint8Array() : await (timings ? timings.measure('download', fetchBytes) : fetchBytes());
        ready.push({ index, bytes });
        buffered += bytes.byteLength;
        peakBufferedBytes = Math.max(peakBufferedBytes, buffered);
      } catch (error) {
        fail(index, error);
      } finally {
        downloading--;
      }
    }

    async function processCard({ index, bytes }: typeof ready[number]) {
      active++;
      peakWorkers = Math.max(peakWorkers, active);
      const workers = tuner.workers;
      const start = performance.now();
      const process = () => read ? read(urls[index]) : readCard(bytes, run, timings);
      try {
        readings[index] = await (timings ? timings.measure('ocr', process) : process());
        tuner.record(workers, performance.now() - start, urls.length - completed - 1,
          active === workers && ready.length > 0);
        completed++;
        update();
      } catch (error) {
        if (error instanceof Error && /out of memory|allocation failed|bad_alloc/i.test(error.message)) tuner.backOff();
        fail(index, error);
      } finally {
        active--;
        buffered -= bytes.byteLength;
      }
    }

    function pump() {
      if (completed === urls.length) return resolve();
      while (active < tuner.workers && ready.length) {
        void processCard(ready.shift()!).then(pump, reject);
      }
      while (next < urls.length && downloading < limits.downloads &&
        buffered + (downloading + 1) * MAX_CROP_BYTES <= limits.bufferBytes) {
        void fetchCard(next++).then(pump, reject);
      }
    }
    pump();
  });
  if (timings) timings.pipeline = {
    downloads: limits.downloads, initial, maxWorkers: limits.maxWorkers, peakWorkers,
    peakBufferedBytes, selected: tuner.best, samples: tuner.samples,
  };

  // Reduce in input order so equal scores always prefer the first screenshot.
  const teams: ExtractedAIResult[] = [];
  let index = 0;
  for (const card of batch.cards) {
    let best: Reading | undefined;
    let score = -Infinity;
    for (let i = 0; i < card.urls.length; i++) {
      const reading = readings[index++];
      if (!reading?.players.length) continue;
      const complete = reading.players.filter(p => p.name && p.kills !== undefined).length;
      const value = complete * 20 + reading.quality + (reading.rank === card.position ? 1 : 0);
      if (value > score) {
        score = value;
        best = reading;
      }
    }
    const players = best?.players ?? [];
    const rank = best?.rank;
    const reviewReason = !best ? 'Could not read this card. Add the players from the image.'
      : rank !== card.position ? `Please check the placement for team #${card.position} against the screenshot.`
      : players.some(p => !p.name || p.kills === undefined) ? 'Fill in the missing name or kills.' : undefined;
    teams.push({
      rank: card.position,
      players,
      kills: players.reduce((sum, player) => sum + (player.kills ?? 0), 0),
      verification_urls: card.urls,
      cell_request_id: batch.cell_request_id,
      onDevice: true,
      reviewReason,
    });
  }
  if (!teams.some(t => t.players?.length)) {
    throw new Error(errors.find(s => s?.startsWith('Unsupported team card')) ??
      'No team cards could be read. Retry the scan or enter results manually.');
  }
  if (tuner.samples.length) options.remember?.(tuner.best);
  return teams;
}
