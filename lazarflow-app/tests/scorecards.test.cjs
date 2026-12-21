const test = require('node:test');
const assert = require('node:assert/strict');
const { encode } = require('fast-png');
const { parseCard, decodeCtc, readCard } = require('../node_modules/.scorecard-tests/src/results/services/scorecardReader');
const { scanCards } = require('../node_modules/.scorecard-tests/src/results/services/teamCards');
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

test('PNG preprocessing, detection, slot assignment and recognizer padding', async () => {
  const width = 775, height = 150;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb[i] = 255;
  const encoded = encode({ width, height, data: rgb, channels: 3 });
  const labels = ['1', 'A', '7', 'B', '0'];
  const result = await readCard(encoded, async (model, data, h, w) => {
    assert.equal(data.length, 3 * h * w);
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
    assert.deepEqual([h, w, data[0], data[w - 1]], [48, 320, -1, 0]);
    return probabilities([tokens.indexOf(labels.shift()) + 1]);
  });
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
