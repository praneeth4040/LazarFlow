import type { ScorecardTimings } from './scorecardTimings';
import { decode as jpeg } from 'jpeg-js';
import { decode as png, hasPngSignature, convertIndexedToRgb } from 'fast-png';
import config from '../../../assets/scorecard/config.json';
import dictionary from '../../../assets/scorecard/dictionary.json';
import { detectBoxes, roundEven, type Box } from './scorecardGeometry';

const { detector, recognizer } = config;
const alphabet = ['', ...dictionary, ' '];
export type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray; channels: number };
type Line = { x: number; y: number; text: string; score: number };
export type CardPlayer = { name: string; kills?: number };
export type Reading = { rank?: number; players: CardPlayer[]; quality: number };
export type Inference = (model: 'detector' | 'recognizer', input: Float32Array, height: number, width: number, batch?: number) => Promise<Float32Array>;

export function decodeCard(bytes: Uint8Array): Pixels {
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

// Normalize the 256 possible rounded pixel values once, using the same FP32
// coefficients as the original per-pixel computation.
const detectorLut = detector.std.map((std, c) => {
  const factor = Math.fround(detector.scale / std);
  const bias = Math.fround(-detector.mean[c] / std);
  return Float32Array.from({ length: 256 }, (_, p) => p * factor + bias);
});
const recognizerLut = Float32Array.from({ length: 256 }, (_, p) => p / 127.5 - 1);

// Bilinear resize directly into NCHW. Leave the right padding zero after
// normalization. Reuse horizontal interpolation coordinates across all rows.
export function tensor(image: Pixels, height: number, width: number, content: number, crop?: Pick<Box,'left'|'top'|'right'|'bottom'>,
  input = new Float32Array(3 * height * width), start = 0) {
  const left = crop?.left ?? 0, top = crop?.top ?? 0;
  const w = (crop?.right ?? image.width) - left, h = (crop?.bottom ?? image.height) - top;
  const { data, channels } = image;
  const stride = image.width * channels;
  const plane = height * width;
  const xOffsets = new Int32Array(content);
  const weights = new Float64Array(content);
  for (let x = 0; x < content; x++) {
    const sx = Math.max(0, Math.min(w - 1, (x + 0.5) * w / content - 0.5));
    const x0 = Math.floor(sx);
    xOffsets[x] = (left + x0) * channels;
    weights[x] = sx - x0;
  }
  const blue = crop ? recognizerLut : detectorLut[0];
  const green = crop ? recognizerLut : detectorLut[1];
  const red = crop ? recognizerLut : detectorLut[2];
  const b = channels < 3 ? 0 : 2, g = channels < 3 ? 0 : 1;
  const last = (left + w - 1) * channels;
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(h - 1, (y + 0.5) * h / height - 0.5));
    const y0 = Math.floor(sy), fy = sy - y0, iy = 1 - fy;
    const row = (top + y0) * stride;
    const dy = y0 + 1 < h ? stride : 0;
    let out = start + y * width;
    for (let x = 0; x < content; x++, out++) {
      const fx = weights[x], ix = 1 - fx;
      const a = row + xOffsets[x], r = xOffsets[x] === last ? a : a + channels;
      const d = a + dy, e = r + dy;
      // Keep the same arithmetic order at half-pixel rounding boundaries.
      input[out] = blue[Math.round((data[a+b]*ix + data[r+b]*fx)*iy + (data[d+b]*ix + data[e+b]*fx)*fy)];
      input[out + plane] = green[Math.round((data[a+g]*ix + data[r+g]*fx)*iy + (data[d+g]*ix + data[e+g]*fx)*fy)];
      input[out + 2 * plane] = red[Math.round((data[a]*ix + data[r]*fx)*iy + (data[d]*ix + data[e]*fx)*fy)];
    }
  }
  return input;
}

export function decodeCtc(probs: Float32Array) {
  const n = recognizer.classes;
  if (alphabet.length !== n || !probs.length || probs.length % n) throw new Error('Invalid recognizer output.');
  let last = -1, sum = 0, count = 0, text = '';
  for (let i = 0; i < probs.length; i += n) {
    let best = 0, max = probs[i];
    for (let j = 1; j < n; j++) {
      const value = probs[i + j];
      if (value > max) { best = j; max = value; }
    }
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

// Keep batches small on mobile. Do not widen shorter inputs to accommodate
// long lines, as that would change the recognizer's sequence length.
const MAX_BATCH = 4;
const singleOnly = new WeakSet<Inference>();

async function recognize(input: Float32Array, width: number, count: number, infer: Inference) {
  const { height, classes } = recognizer;
  if (count === 1) return [await infer('recognizer', input, height, width)];
  try {
    const output = await infer('recognizer', input, height, width, count);
    const stride = output.length / count;
    if (!stride || stride % classes) throw new Error('Invalid recognition batch.');
    return Array.from({ length: count }, (_, i) => output.subarray(i * stride, (i + 1) * stride));
  } catch {
    // A backend that rejects dynamic batches can still read the same crops.
    singleOnly.add(infer);
    const stride = input.length / count;
    const outputs: Float32Array[] = [];
    for (let i = 0; i < count; i++) {
      outputs.push(await infer('recognizer', input.slice(i * stride, (i + 1) * stride), height, width));
    }
    return outputs;
  }
}

export async function readCard(bytes: Uint8Array, infer: Inference, timings?: ScorecardTimings): Promise<Reading> {
  const image = timings ? timings.measureSync('decode', () => decodeCard(bytes)) : decodeCard(bytes);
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
  const resize = () => tensor(image, dh, dw, dw);
  const map = await infer('detector', timings ? timings.measureSync('resize', resize) : resize(), dh, dw);
  const locate = () => detectBoxes(map, dw, dh, width, height);
  const boxes = timings ? timings.measureSync('boxes', locate) : locate();
  const crops = boxes.map(box => {
    const scaled = recognizer.height * (box.right - box.left) / (box.bottom - box.top);
    const rw = Math.min(recognizer.max_width, Math.max(recognizer.min_width, Math.floor(scaled)));
    return { box, rw, content: Math.min(rw, Math.ceil(scaled)) };
  });
  const lines: Line[] = [];
  for (let i = 0; i < crops.length;) {
    const { rw } = crops[i];
    // Cap the input buffer at four standard-width crops or one wide crop.
    const limit = singleOnly.has(infer) ? 1 : Math.max(1, Math.floor(MAX_BATCH * recognizer.min_width / rw));
    let count = 1;
    while (count < limit && crops[i + count]?.rw === rw) count++;
    const prepare = () => {
      const stride = 3 * recognizer.height * rw;
      const input = new Float32Array(count * stride);
      for (let j = 0; j < count; j++) {
        const { box, content } = crops[i + j];
        tensor(image, recognizer.height, rw, content, box, input, j * stride);
      }
      return input;
    };
    const input = timings ? timings.measureSync('resize', prepare) : prepare();
    const outputs = await recognize(input, rw, count, infer);
    const decode = () => {
      for (let j = 0; j < count; j++) {
        const { x, y } = crops[i + j].box;
        lines.push({ x, y, ...decodeCtc(outputs[j]) });
      }
    };
    if (timings) timings.measureSync('ctc', decode);
    else decode();
    i += count;
  }
  return parseCard(lines, width, height);
}
