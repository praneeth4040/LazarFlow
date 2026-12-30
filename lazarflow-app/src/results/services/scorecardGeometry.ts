import config from '../../../assets/scorecard/config.json';

type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number; x: number; y: number };

export function roundEven(value: number): number {
  const n = Math.floor(value);
  return value - n === 0.5 ? n + (n & 1) : Math.round(value);
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

// The minimum-area rectangle has an edge parallel to an edge of the convex hull.
function rectangle(points: Point[], minSide: number): Point[] | null {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (ordered: Point[]) => {
    const chain: Point[] = [];
    for (const p of ordered) {
      while (chain.length > 1 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  const hull = half(points).concat(half(points.reverse()));
  if (hull.length < 3) return null;

  let area = Infinity;
  let best: Point[] | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const u = (b.x - a.x) / length, v = (b.y - a.y) / length;
    let l = Infinity, r = -Infinity, t = Infinity, d = -Infinity;
    for (const p of hull) {
      const x = u * p.x + v * p.y, y = u * p.y - v * p.x;
      l = Math.min(x, l); r = Math.max(x, r);
      t = Math.min(y, t); d = Math.max(y, d);
    }
    const size = (r - l) * (d - t);
    if (size >= area - 1e-6) continue;
    area = size;
    const corner = (x: number, y: number) => ({ x: x * u - y * v, y: x * v + y * u });
    best = Math.min(r - l, d - t) < minSide ? null :
      [corner(l, t), corner(r, t), corner(r, d), corner(l, d)];
  }
  return best;
}

function boxScore(prob: Float32Array, width: number, height: number, quad: Point[]) {
  const xs = quad.map(p => p.x), ys = quad.map(p => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs)));
  const top = Math.max(0, Math.floor(Math.min(...ys)));
  const right = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const bottom = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  let sum = 0, count = 0;
  // Most upright text boxes are axis aligned. Their entire integer interior
  // contributes to the score, without four edge tests per pixel.
  if (quad.every((p, i) => {
    const next = quad[(i + 1) % 4];
    return (p.x === next.x || p.y === next.y) && Number.isInteger(p.x) && Number.isInteger(p.y);
  })) {
    for (let y = top; y <= bottom; y++) {
      const end = y * width + right;
      for (let i = y * width + left; i <= end; i++) sum += prob[i];
    }
    return sum / ((right - left + 1) * (bottom - top + 1));
  }
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      let inside = true;
      for (let i = 0; i < 4; i++) {
        const a = quad[i], b = quad[(i + 1) % 4];
        if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < -1e-5) {
          inside = false;
          break;
        }
      }
      if (inside) { sum += prob[y * width + x]; count++; }
    }
  }
  return count ? sum / count : 0;
}

// DB unclip distance = area * ratio / perimeter. Offset the four corners
// with rounded joins, then fit the second rectangle just like the ZIP reader.
function expand(q: Point[]): Point[] {
  const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = length(q[0], q[1]), h = length(q[1], q[2]);
  const distance = config.detector.unclip_ratio * w * h / (2 * (w + h));
  const step = 2 * Math.acos(1 - Math.min(0.25, 0.25 / distance));
  const points: Point[] = [];
  const corners = q.map(p => ({ x: Math.trunc(p.x), y: Math.trunc(p.y) }));
  const normals = corners.map((p, i) => {
    const next = corners[(i + 1) % 4];
    return Math.atan2(p.x - next.x, next.y - p.y);
  });
  corners.forEach((p, i) => {
    const start = normals[(i + 3) % 4];
    const arc = (normals[i] - start + 2 * Math.PI) % (2 * Math.PI);
    const steps = Math.max(1, Math.round(arc / step));
    for (let j = 0; j <= steps; j++) {
      const angle = j === steps ? normals[i] : start + j * step;
      points.push({ x: Math.round(p.x + distance * Math.cos(angle)), y: Math.round(p.y + distance * Math.sin(angle)) });
    }
  });
  return points;
}

export function detectBoxes(prob: Float32Array, width: number, height: number, cardW: number, cardH: number): Box[] {
  if (prob.length !== width * height) throw new Error('Unexpected scorecard detection output.');
  const { threshold, box_threshold, max_candidates } = config.detector;
  const seen = new Uint8Array(prob.length);
  const boxes: Box[] = [];
  let candidates = 0;
  // Flood-fill horizontal runs. Only their endpoints can affect the convex
  // hull. Include one extra pixel on each side for diagonal connectivity.
  for (let start = 0; start < prob.length && candidates < max_candidates; start++) {
    if (prob[start] <= threshold || seen[start]) continue;
    candidates++;
    const edge: Point[] = [];
    const pending = [start];
    while (pending.length) {
      const index = pending.pop()!;
      if (seen[index]) continue;
      const y = Math.floor(index / width), row = y * width;
      let left = index, right = index;
      while (left > row && prob[left - 1] > threshold) left--;
      while (right + 1 < row + width && prob[right + 1] > threshold) right++;
      seen.fill(1, left, right + 1);
      edge.push({ x: left - row, y });
      if (right !== left) edge.push({ x: right - row, y });
      for (let dy = -width; dy <= width; dy += 2 * width) {
        if (row + dy < 0 || row + dy >= prob.length) continue;
        const end = Math.min(row + width - 1, right + 1) + dy;
        for (let i = Math.max(row, left - 1) + dy; i <= end; i++) {
          if (prob[i] <= threshold || seen[i]) continue;
          pending.push(i);
          while (i < end && prob[i + 1] > threshold) i++;
        }
      }
    }
    const quad = rectangle(edge, 3);
    if (!quad || boxScore(prob, width, height, quad) < box_threshold) continue;
    const expanded = rectangle(expand(quad), 5);
    if (!expanded) continue;
    const xs = expanded.map(p => Math.max(0, Math.min(cardW, roundEven(p.x * cardW / width))));
    const ys = expanded.map(p => Math.max(0, Math.min(cardH, roundEven(p.y * cardH / height))));
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const pad = right - left > bottom - top ? config.recognizer.wide_crop_padding : 0;
    boxes.push({
      left: Math.max(0, left - pad), right: Math.min(cardW, right + 1 + pad),
      top: Math.max(0, top - pad), bottom: Math.min(cardH, bottom + 1 + pad),
      x: xs.reduce((sum, x) => sum + x, 0) / (4 * cardW),
      y: ys.reduce((sum, y) => sum + y, 0) / (4 * cardH),
    });
  }
  return boxes.sort((a, b) => a.top - b.top || a.left - b.left);
}
