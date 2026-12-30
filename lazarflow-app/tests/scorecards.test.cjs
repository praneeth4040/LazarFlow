const test = require('node:test');
const assert = require('node:assert/strict');
const { encode } = require('fast-png');
const { parseCard, decodeCtc, readCard } = require('../node_modules/.scorecard-tests/src/results/services/scorecardReader');
const { scanCards } = require('../node_modules/.scorecard-tests/src/results/services/teamCards');
const { WorkerTuner, scanLimits, MAX_CROP_BYTES } = require('../node_modules/.scorecard-tests/src/results/services/scorecardConcurrency');
const tokens = require('../assets/scorecard/dictionary.json');

function probabilities(ids) {
  const logits = new Float32Array(ids.length * 510);
  ids.forEach((id, i) => { logits[i * 510 + id] = 1; });
  return logits;
}

test('CTC keeps Unicode, collapses repeats, and treats a blank as a separator', () => {
  const index = tokens.findIndex(t => t.codePointAt(0) > 127);
  assert.ok(index >= 0);
  const id = index + 1;
  assert.equal(decodeCtc(probabilities([id, id, 0, id, 509, 1])).text, tokens[index].repeat(2) + ' 0');
});

test('single row 625px card retains a real zero and an unread kill separately', () => {
  const line = (x, text) => ({ x, y: 0.38, text, score: 0.95 });
  const card = parseCard([line(0.065, '3'), line(0.27, 'Alice'), line(0.434, '0'),
    line(0.672, 'Bob'), line(0.835, 'O')], 625, 95);
  assert.equal(card.rank, 3);
  assert.deepEqual(card.players, [{ name: 'Alice', kills: 0 }, { name: 'Bob', kills: undefined }]);
});

async function scanFixture(rejectBatch = false) {
  const width = 775, height = 150;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb[i] = 255;
  const encoded = encode({ width, height, data: rgb, channels: 3 });
  const labels = ['1', 'A', '7', 'B', '0'];
  const calls = [];
  const result = await readCard(encoded, async (model, data, h, w, batch = 1) => {
    assert.equal(data.length, batch * 3 * h * w);
    if (model === 'detector') {
      assert.equal(w % 32, 0);
      assert.ok(data[0] < 0 && data[2 * h * w] > 0);
      const map = new Float32Array(w * h);
      for (const [x, y] of [[0.065, 0.15], [0.25, 0.29], [0.381, 0.29], [0.69, 0.71], [0.822, 0.71]]) {
        const start = Math.floor(x * w) + Math.floor(y * h) * w;
        for (let i = 0; i < 10; i++) map.fill(0.9, start + i * w, start + i * w + 10);
      }
      return map;
    }
    calls.push(batch);
    if (rejectBatch && batch > 1) throw new Error('Single inputs only');
    for (let i = 0; i < batch; i++) {
      const offset = i * 3 * h * w;
      assert.deepEqual([h, w, data[offset], data[offset + w - 1]], [48, 320, -1, 0]);
    }
    return probabilities(labels.splice(0, batch).map(label => tokens.indexOf(label) + 1));
  });
  return { result, calls };
}

test('PNG preprocessing and padded recognition preserve slot order across batch boundaries', async () => {
  const { result, calls } = await scanFixture();
  assert.deepEqual(calls, [4, 1]);
  assert.equal(result.rank, 1);
  assert.deepEqual(result.players, [{ name: 'A', kills: 7 }, { name: 'B', kills: 0 }]);
});

test('overlapping cards never double count and failed ranks stay available for review', async () => {
  const batch = { cell_request_id: 'req', cards: [{ position: 1, urls: ['a', 'b'] }, { position: 2, urls: ['c'] }] };
  const result = await scanCards(batch, null, () => {}, async url => {
    if (url === 'c') throw new Error('offline');
    return { rank: 1, quality: url === 'a' ? 0.5 : 1, players: [{ name: 'A', kills: 7 }] };
  });
  assert.equal(result[0].kills, 7);
  assert.equal(result[0].cell_request_id, 'req');
  assert.deepEqual(result[0].verification_urls, ['a', 'b']);
  assert.ok(result[1].reviewReason);
  assert.deepEqual(result[1].players, []);
  await assert.rejects(scanCards(batch, null, () => {}, async () => { throw new Error(); }), /No team cards/);
});

const tick = () => new Promise(resolve => setImmediate(resolve));

test('downloads refill independently while two OCR slots are busy and recover from inference failure', async t => {
  const { ScorecardTimings } = require('../node_modules/.scorecard-tests/src/results/services/scorecardTimings');
  const timings = new ScorecardTimings();
  const image = encode({ width: 625, height: 95, channels: 3, data: new Uint8Array(625 * 95 * 3) });
  const downloads = [];
  let releaseDownloads;
  const gate = new Promise(resolve => { releaseDownloads = resolve; });
  t.mock.method(global, 'fetch', async url => {
    downloads.push(url);
    await gate;
    return { ok: true, arrayBuffer: async () => image.slice().buffer };
  });
  const pending = [];
  let calls = 0;
  let active = 0;
  let peak = 0;
  const infer = async (model, data, h, w) => {
    const id = ++calls;
    peak = Math.max(peak, ++active);
    if (id <= 2) await new Promise(resolve => pending.push(resolve));
    active--;
    if (id === 1) throw new Error('failed detector');
    return new Float32Array(w * h); // No text found in these blank images.
  };
  const cards = Array.from({ length: 8 }, (_, i) => ({ position: i + 1, urls: ['https://test/' + i] }));
  const progress = [];
  const done = assert.rejects(scanCards({ cards }, infer, msg => progress.push(msg), undefined, timings), /No team cards/);
  assert.equal(downloads.length, 4);
  releaseDownloads();
  await tick();
  assert.equal(calls, 2);
  assert.equal(downloads.length, 8);
  pending.forEach(resolve => resolve());
  await done;
  assert.equal(peak, 2);
  assert.equal(calls, 8);
  assert.equal(new Set(downloads).size, 8);
  assert.deepEqual(progress, [0, 12, 25, 37, 50, 62, 75, 87, 100]);
  for (const stage of ['download', 'ocr', 'detector']) assert.equal(timings.stages[stage].calls, 8);
});

test('out-of-order completion retains input ranks and the first equally good duplicate', async () => {
  const cards = [{ position: 3, urls: ['a', 'b'] }, { position: 1, urls: ['c'] }];
  let finishFirst;
  const gate = new Promise(resolve => { finishFirst = resolve; });
  const finished = [];
  const result = scanCards({ cards }, null, () => {}, async url => {
    if (url === 'a') await gate;
    finished.push(url);
    return { rank: url === 'c' ? 1 : 3, quality: 1, players: [{ name: url, kills: 0 }] };
  });
  await tick();
  assert.deepEqual(finished, ['b', 'c']);
  finishFirst();
  const teams = await result;
  assert.deepEqual(teams.map(team => team.rank), [3, 1]);
  assert.deepEqual(teams.map(team => team.players[0].name), ['a', 'c']);
  assert.equal(teams[0].reviewReason, undefined);
});

test('an unsupported card error survives earlier empty readings and later download failures', async () => {
  const cards = [{ position: 1, urls: ['empty', 'invalid', 'offline'] }];
  await assert.rejects(scanCards({ cards }, null, () => {}, async url => {
    if (url === 'empty') return { players: [] };
    throw new Error(url === 'invalid' ? 'Unsupported team card (500 × 100)' : 'offline');
  }), /Unsupported team card/);
});

test('reader setup overlaps separation and a retry reuses only the matching successful upload', async () => {
  const { prepareScan } = require('../node_modules/.scorecard-tests/src/results/services/teamCards');
  const cache = { current: null };
  const batch = { cards: [{ position: 1, urls: ['a'] }] };
  const started = [];
  let finishUpload;
  const upload = new Promise(resolve => { finishUpload = resolve; });
  const first = prepareScan(
    async () => { started.push('reader'); throw new Error('reader unavailable'); },
    async () => { started.push('upload'); return upload; },
    cache, 'one',
  );
  assert.deepEqual(started, ['reader', 'upload']);
  finishUpload(batch);
  await assert.rejects(first, /reader unavailable/);
  const infer = async () => new Float32Array();
  const retry = await prepareScan(async () => infer, async () => assert.fail('duplicate upload'), cache, 'one');
  assert.equal(retry.batch, batch);
  assert.equal(retry.infer, infer);
  await assert.rejects(prepareScan(async () => infer, async () => ({ cards: [] }), cache, 'two'), /No team cards/);
  assert.equal(cache.current.key, 'one');
});

test('a rejected recognition batch falls back to single crops with identical results', async () => {
  const normal = await scanFixture();
  const fallback = await scanFixture(true);
  assert.deepEqual(fallback.calls, [4, 1, 1, 1, 1, 1]);
  assert.deepEqual(fallback.result, normal.result);
});

test('horizontal runs join across diagonal neighbors and stay separate across row boundaries', () => {
  const { detectBoxes } = require('../node_modules/.scorecard-tests/src/results/services/scorecardGeometry');
  const w = 100, h = 40;
  const map = new Float32Array(w * h);
  const square = (x, y) => {
    for (let row = y; row < y + 10; row++) map.fill(1, row * w + x, row * w + x + 10);
  };
  square(0, 2);
  square(90, 2);
  square(35, 10);
  square(45, 20);
  const boxes = detectBoxes(map, w, h, w, h).sort((a, b) => a.left - b.left);
  assert.equal(boxes.length, 3);
  assert.equal(boxes[0].left, 0);
  assert.equal(boxes[2].right, w);
  assert.ok(boxes[1].left < 35 && boxes[1].right > 54);
});

test('device limits respect physical memory, Android heap, CPU hints and unknown hardware', () => {
  const mb = 1024 ** 2;
  assert.equal(scanLimits().maxWorkers, 2);
  assert.equal(scanLimits(8192 * mb, 128 * mb).maxWorkers, 1);
  assert.equal(scanLimits(2048 * mb).initial, 1);
  assert.equal(scanLimits(4096 * mb).downloads, 8);
  assert.equal(scanLimits(8192 * mb, 512 * mb, 4).maxWorkers, 2);
  assert.equal(scanLimits(8192 * mb, 512 * mb, 8).maxWorkers, 4);
  assert.equal(scanLimits(8192 * mb, 512 * mb).downloads, 12);
});

test('tuning ignores download starvation, retains helpful workers and reverses a slowdown', () => {
  const limits = scanLimits(8 * 1024 ** 3);
  const tuner = new WorkerTuner(limits, 99);
  const sample = (ms, ready = true) => {
    for (let i = 0; i < 4; i++) tuner.record(tuner.workers, ms, 12, ready);
  };
  sample(300, false);
  assert.equal(tuner.samples.length, 0);
  sample(1000);
  assert.equal(tuner.workers, 3);
  sample(1200);
  assert.equal(tuner.workers, 4);
  sample(2000);
  assert.equal(tuner.workers, 3);
  assert.equal(tuner.best, 3);
  assert.equal(new WorkerTuner(limits, tuner.best).workers, 3);
  sample(2000);
  assert.equal(tuner.workers, 2);
  tuner.backOff();
  assert.equal(tuner.workers, 1);
});

test('a full encoded buffer stops downloads until OCR frees space', async t => {
  const image = encode({ width: 625, height: 95, channels: 3, data: new Uint8Array(625 * 95 * 3) });
  let requests = 0;
  t.mock.method(global, 'fetch', async () => {
    requests++;
    return { ok: true, arrayBuffer: async () => image.slice().buffer };
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const cards = [1, 2, 3].map(position => ({ position, urls: ['https://test/' + position] }));
  const limits = { ...scanLimits(), bufferBytes: MAX_CROP_BYTES };
  const done = assert.rejects(scanCards({ cards }, async (_, data, h, w) => {
    await gate;
    return new Float32Array(h * w);
  }, () => {}, undefined, undefined, { limits }), /No team cards/);
  await tick();
  assert.equal(requests, 1);
  release();
  await done;
  assert.equal(requests, 3);
});

test('adaptive queue remembers the winning count without changing 22 results', async () => {
  const { ScorecardTimings } = require('../node_modules/.scorecard-tests/src/results/services/scorecardTimings');
  const timings = new ScorecardTimings();
  const cards = Array.from({ length: 22 }, (_, i) => ({ position: i + 1, urls: [String(i + 1)] }));
  let saved;
  const teams = await scanCards({ cards }, null, () => {}, async url => {
    await new Promise(resolve => setTimeout(resolve, 12));
    return { rank: Number(url), quality: 1, players: [{ name: url, kills: 1 }] };
  }, timings, { limits: scanLimits(8 * 1024 ** 3), remember: n => { saved = n; } });
  assert.deepEqual(teams.map(t => t.players[0].name), cards.map(c => c.urls[0]));
  assert.equal(timings.pipeline.initial, 2);
  assert.ok(timings.pipeline.peakWorkers >= 3 && timings.pipeline.peakWorkers <= 4);
  assert.equal(saved, timings.pipeline.selected);
});
