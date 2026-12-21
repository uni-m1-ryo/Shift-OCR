export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

// 大津の方法で、暗部と明部のクラス間分散を最大にする。
function threshold(pixels: Uint8Array): number {
  const counts = new Uint32Array(256);
  let total = 0;
  for (const p of pixels) {
    counts[p]!++;
    total += p;
  }
  let count = 0, sum = 0, best = 0, cutoff = -1;
  for (let p = 0; p < counts.length; p++) {
    count += counts[p]!;
    sum += p * counts[p]!;
    const rest = pixels.length - count;
    if (!count || !rest) continue;
    const variance = count * rest * (sum / count - (total - sum) / rest) ** 2;
    if (variance > best) {
      best = variance;
      cutoff = p;
    }
  }
  return cutoff;
}

export function estimateSkewDegrees(
  img: GrayImage,
  { maxAngle = 5, step = 0.05 }: { maxAngle?: number; step?: number } = {},
): { angle: number; confidence: number } {
  const none = { angle: 0, confidence: 0 };
  if (!img.width || !img.height || !img.data.length ||
      !(step > 0) || !(maxAngle > 0 && maxAngle < 90)) return none;

  const ratio = Math.max(1, img.width / 800);
  const width = Math.min(800, img.width);
  const height = Math.ceil(img.height / ratio);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const start = Math.floor(y * ratio) * img.width;
    for (let x = 0; x < width; x++) {
      pixels[y * width + x] = img.data[start + Math.floor(x * ratio)]!;
    }
  }
  const cutoff = threshold(pixels);
  if (cutoff < 0) return none;

  // 列ごとに暗画素の行番号をまとめ、角度ごとの移動量を列単位で計算する。
  const columns: number[][] = Array.from({ length: width }, () => []);
  let dark = 0;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i]! <= cutoff) {
      columns[i % width]!.push(Math.floor(i / width));
      dark++;
    }
  }

  const rows = new Uint32Array(height);
  function score(angle: number) {
    // 回転後の y を cos で割ると y + x tan θ。上下端の欠ける行は除外する。
    const slope = Math.tan(angle * Math.PI / 180);
    const margin = Math.ceil(Math.abs(slope) * width / 2);
    rows.fill(0);
    for (let x = 0; x < width; x++) {
      const shift = Math.round((x - width / 2) * slope);
      const column = columns[x]!;
      for (let i = 0; i < column.length; i++) {
        const y = column[i]! + shift;
        if (y >= margin && y < height - margin) rows[y]!++;
      }
    }
    let sharpness = 0;
    for (let y = margin + 1; y < height - margin; y++) {
      sharpness += (rows[y]! - rows[y - 1]!) ** 2;
    }
    return sharpness;
  }

  const limit = Math.floor(maxAngle / step + 1e-9);
  if (!Number.isSafeInteger(limit) || limit < 1) return none;
  const stride = Math.min(limit, Math.max(1, Math.round(0.25 / step)));
  let best = 0, index = 0, total = 0, samples = 0;
  function tryAngle(i: number) {
    const value = score(i * step);
    if (value > best || (value === best && Math.abs(i) < Math.abs(index))) {
      best = value;
      index = i;
    }
    return value;
  }
  const extent = Math.floor(limit / stride) * stride;
  for (let i = -extent; i <= extent; i += stride) {
    total += tryAngle(i);
    samples++;
  }
  const center = index;
  for (let i = Math.max(-limit, center - stride); i <= Math.min(limit, center + stride); i++) {
    tryAngle(i);
  }
  // 独立なノイズの差分二乗和の期待値は暗画素数の2倍以下。
  if (best <= 4 * dark) return none;
  const confidence = 1 - total / samples / best;
  return confidence < 0.2 ? none : { angle: index * step, confidence };
}
