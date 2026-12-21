import { decode as jpeg } from 'jpeg-js';
import { decode as png, hasPngSignature, convertIndexedToRgb } from 'fast-png';
import config from '../../../assets/scorecard/config.json';
import dictionary from '../../../assets/scorecard/dictionary.json';
import { detectBoxes, roundEven, type Box } from './scorecardGeometry';

const { detector, recognizer } = config;
const alphabet = ['', ...dictionary, ' '];
type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray; channels: number };
type Line = { x: number; y: number; text: string; score: number };
export type CardPlayer = { name: string; kills?: number };
export type Reading = { rank?: number; players: CardPlayer[]; quality: number };
export type Inference = (model: 'detector' | 'recognizer', input: Float32Array, height: number, width: number) => Promise<Float32Array>;

function decodeCard(bytes: Uint8Array): Pixels {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('The team card is too large.');
  if (hasPngSignature(bytes)) {
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (header.getUint32(16) > 2048 || header.getUint32(20) > 1024) throw new Error('Invalid card size.');
    const image = png(bytes);
    const { width, height } = image;
    const data = image.palette ? convertIndexedToRgb(image) : image.data;
    if (data instanceof Uint16Array) throw new Error('Expected an 8-bit team card.');
    return { width, height, data, channels: data.length / (width * height) };
  }
  return { ...jpeg(bytes, { useTArray: true, formatAsRGBA: false, maxResolutionInMP: 2, maxMemoryUsageInMB: 32 }), channels: 3 };
}

// Bilinear resize directly into NCHW. Both networks expect BGR and the
// recognizer's right padding stays zero AFTER normalization.
function tensor(image: Pixels, height: number, width: number, content: number, crop?: Box) {
  const left = crop?.left ?? 0, top = crop?.top ?? 0;
  const w = (crop?.right ?? image.width) - left, h = (crop?.bottom ?? image.height) - top;
  const { data, channels } = image;
  const stride = image.width * channels;
  const plane = height * width;
  const input = new Float32Array(3 * plane);
  const factor = detector.std.map(s => Math.fround(detector.scale / s));
  const bias = detector.mean.map((m, i) => Math.fround(-m / detector.std[i]));
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(h - 1, (y + 0.5) * h / height - 0.5));
    const y0 = Math.floor(sy), fy = sy - y0;
    const row = (top + y0) * stride;
    const dy = y0 + 1 < h ? stride : 0;
    for (let x = 0; x < content; x++) {
      const sx = Math.max(0, Math.min(w - 1, (x + 0.5) * w / content - 0.5));
      const x0 = Math.floor(sx), fx = sx - x0;
      const dx = x0 + 1 < w ? channels : 0;
      const offset = row + (left + x0) * channels;
      for (let c = 0; c < 3; c++) {
        const index = offset + (channels < 3 ? 0 : 2 - c);
        const a = data[index] * (1 - fx) + data[index + dx] * fx;
        const b = data[index + dy] * (1 - fx) + data[index + dy + dx] * fx;
        const pixel = Math.round(a * (1 - fy) + b * fy);
        input[c * plane + y * width + x] = crop ? pixel / 127.5 - 1 : pixel * factor[c] + bias[c];
      }
    }
  }
  return input;
}

export function decodeCtc(probs: Float32Array) {
  const n = recognizer.classes;
  if (alphabet.length !== n || !probs.length || probs.length % n) throw new Error('Invalid recognizer output.');
  let last = -1, sum = 0, count = 0, text = '';
  for (let i = 0; i < probs.length; i += n) {
    let best = 0;
    for (let j = 1; j < n; j++) if (probs[i + j] > probs[i + best]) best = j;
    if (best !== recognizer.blank_id && best !== last) {
      text += alphabet[best];
      sum += probs[i + best];
      count++;
    }
    last = best;
  }
  return { text: text.trim(), score: count ? sum / count : 0 };
}

// Slot order follows scorecard_onnx.py: rank, then alternating names and
// eliminations from left to right, top row first. Missing kills remain unknown.
export function parseCard(lines: Line[], width: number, height: number): Reading {
  const single = width === 625 && height <= 100;
  const centers = width === 625 ? [0.27, 0.434, 0.672, 0.835] : [0.25, 0.381, 0.69, 0.822];
  const slots = new Map<number, { text: string; quality: number }>();
  for (const { x, y, text, score } of lines) {
    let slot = 0, dx = Math.abs(x - 0.065), dy = Math.abs(y - 0.5);
    if (x >= 0.13) {
      const col = centers.reduce((best, v, i) => Math.abs(v - x) < Math.abs(centers[best] - x) ? i : best, 0);
      const bottom = !single && y > 0.5;
      dx = Math.abs(x - centers[col]);
      dy = Math.abs(y - (single ? 0.38 : bottom ? 0.71 : 0.29));
      if (dx > (col % 2 ? 0.04 : 0.09) || dy > 0.23) continue;
      slot = 1 + col + (bottom ? 4 : 0);
    }
    if (!text || (slot % 2 === 0 && !/^[0-9]{1,2}$/.test(text))) continue;
    const quality = score - 3 * dx - dy;
    if ((slots.get(slot)?.quality ?? -Infinity) < quality) slots.set(slot, { text, quality });
  }
  const players: CardPlayer[] = [];
  for (let i = 1; i <= (single ? 3 : 7); i += 2) {
    const name = slots.get(i)?.text ?? '';
    const kills = slots.get(i + 1)?.text;
    if (name || kills !== undefined) players.push({ name, kills: kills === undefined ? undefined : Number(kills) });
  }
  return {
    rank: slots.has(0) ? Number(slots.get(0)!.text) : undefined,
    players,
    quality: Array.from(slots.values()).reduce((sum, s) => sum + s.quality, 0),
  };
}

export async function readCard(bytes: Uint8Array, infer: Inference): Promise<Reading> {
  const image = decodeCard(bytes);
  const { width, height } = image;
  if (!config.supported_card_widths.includes(width) || height < 32 || height > width) {
    throw new Error(`Unsupported team card (${width} × ${height}). Expected a 625 or 775 pixel Free Fire panel.`);
  }
  const scale = Math.max(1, detector.min_side / Math.min(width, height));
  const w = Math.floor(width * scale), h = Math.floor(height * scale);
  const limit = Math.min(1, detector.max_side / Math.max(w, h));
  const multiple = detector.dimension_multiple;
  const dim = (v: number) => multiple * Math.max(1, roundEven(Math.floor(v * limit) / multiple));
  const dw = dim(w), dh = dim(h);
  const map = await infer('detector', tensor(image, dh, dw, dw), dh, dw);
  const boxes = detectBoxes(map, dw, dh, width, height);
  const lines: Line[] = [];
  for (const box of boxes) {
    const scaled = recognizer.height * (box.right - box.left) / (box.bottom - box.top);
    const rw = Math.min(recognizer.max_width, Math.max(recognizer.min_width, Math.floor(scaled)));
    const input = tensor(image, recognizer.height, rw, Math.min(rw, Math.ceil(scaled)), box);
    const output = await infer('recognizer', input, recognizer.height, rw);
    lines.push({ x: box.x, y: box.y, ...decodeCtc(output) });
  }
  return parseCard(lines, width, height);
}
