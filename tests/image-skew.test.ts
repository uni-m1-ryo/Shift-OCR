import { expect, test } from "vitest";
import { estimateSkewDegrees, type GrayImage } from "../src/lib/image/skew";

function grid(width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height).fill(255);
  for (let y = 16; y < height - 16; y++) {
    for (let x = 16; x < width - 16; x++) {
      const u = x % 50, v = y % 40;
      if (u < 2 || v < 2 || (u >= 10 && u < 18 && v >= 12 && v < 25)) {
        data[y * width + x] = 0;
      }
    }
  }
  return { width, height, data };
}

function rotate(img: GrayImage, degrees: number): GrayImage {
  const { width, height } = img;
  const data = new Uint8Array(width * height).fill(255);
  const rad = degrees * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - width / 2, dy = y - height / 2;
      const sx = Math.round(width / 2 + dx * c + dy * s);
      const sy = Math.round(height / 2 - dx * s + dy * c);
      if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
        data[y * width + x] = img.data[sy * width + sx]!;
      }
    }
  }
  return { width, height, data };
}

test.each([1.5, -0.65, 0, 3])("格子の傾き %d° を補正する", degrees => {
  const result = estimateSkewDegrees(rotate(grid(720, 960), degrees));
  expect(Math.abs(result.angle + degrees)).toBeLessThanOrEqual(0.15);
  expect(result.confidence).toBeGreaterThan(0.2);
  expect(result.confidence).toBeLessThanOrEqual(1);
});

test("指定した範囲と刻みで補正する", () => {
  const img = rotate(grid(720, 960), -0.8);
  const result = estimateSkewDegrees(img, { maxAngle: 1, step: 0.2 });
  expect(result.angle).toBeCloseTo(0.8);
});

test("1200×1600 の推定は2秒以内", () => {
  const img = rotate(grid(1200, 1600), 0.65);
  const start = performance.now();
  const result = estimateSkewDegrees(img);
  expect(performance.now() - start).toBeLessThan(2000);
  expect(Math.abs(result.angle + 0.65)).toBeLessThanOrEqual(0.15);
});

test("空画像・白紙・全黒・ノイズでは補正しない", () => {
  let seed = 42;
  const noise = Uint8Array.from({ length: 320 * 240 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  for (const data of [new Uint8Array(), noise, new Uint8Array(noise.length), new Uint8Array(noise.length).fill(255)]) {
    expect(estimateSkewDegrees({ width: data.length ? 320 : 0, height: data.length / 320, data }))
      .toEqual({ angle: 0, confidence: 0 });
  }
});
