import { describe, expect, it } from "vitest";
import { detectHorizontalLines, dropCloseLines, shrinkGray, suggestCrop } from "@/lib/image/grid";
import type { GrayImage } from "@/lib/image/skew";

// 合成の勤務表: 実画像（docs/DESIGN.md の実験）と同じ構造を小さく再現する。
// - y=10 に紙の端の線（表とは無関係）
// - 表の上端 100、見出しの下端 160
// - 5人分の区画（高さ58）。境界 160,218,276,334,392,450。450 の7px下にもう1本（二重線）
// - 各区画の中ほどに上段・下段を分ける線。名前の列（x<200）は横切らない
// - 3人目の境界の14px下（y=290）に、名前の列を横切る文字の並び（職種名）
const W = 800, H = 600;
const NAME_COL_RIGHT = 200;
const BOUNDARIES = [160, 218, 276, 334, 392, 450];

function makeTable(opts: { noTopLine?: boolean } = {}): GrayImage {
  const data = new Uint8Array(W * H).fill(235);
  const hline = (y: number, x0: number, x1: number, t = 2) => {
    for (let yy = y; yy < y + t; yy++) for (let x = x0; x <= x1; x++) data[yy * W + x] = 60;
  };
  const vline = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) data[y * W + x] = 60;
  };
  hline(10, 0, W - 1); // 紙の端
  if (!opts.noTopLine) hline(100, 40, 780); // 表の上端
  hline(130, NAME_COL_RIGHT, 780, 1); // 見出しの日付と曜日の間（名前の列は「区分」が2段ぶち抜き）
  for (const y of BOUNDARIES) hline(y, 40, 780);
  hline(457, 40, 780); // 二重線
  for (let i = 0; i < BOUNDARIES.length - 1; i++) {
    hline(BOUNDARIES[i]! + 29, NAME_COL_RIGHT, 780, 1); // 上段・下段を分ける線
  }
  // 文字の並び（細かい字が連なる。高さ6px、字間1px）
  for (let x = 60; x < 190; x++) if (x % 7 !== 0) for (let y = 287; y < 293; y++) data[y * W + x] = 70;
  // 縦線
  for (const x of [40, 60, NAME_COL_RIGHT]) vline(x, 100, 458);
  for (let x = NAME_COL_RIGHT + 25; x <= 780; x += 25) vline(x, 100, 458);
  return { width: W, height: H, data };
}

describe("dropCloseLines", () => {
  it("間隔の中央値の6割より近い線を捨てる", () => {
    expect(dropCloseLines([100, 160, 174, 218, 276, 334, 341])).toEqual([100, 160, 218, 276, 334]);
  });
  it("短い入力はそのまま", () => {
    expect(dropCloseLines([5, 9])).toEqual([5, 9]);
    expect(dropCloseLines([])).toEqual([]);
  });
});

describe("detectHorizontalLines", () => {
  it("表の横線を見つける", () => {
    const lines = detectHorizontalLines(makeTable());
    for (const y of [100, ...BOUNDARIES]) {
      expect(lines.some((l) => Math.abs(l - y) <= 2)).toBe(true);
    }
  });
  it("白紙・小さすぎる画像では空", () => {
    expect(detectHorizontalLines({ width: 100, height: 100, data: new Uint8Array(10000).fill(255) })).toEqual([]);
    expect(detectHorizontalLines({ width: 4, height: 4, data: new Uint8Array(16) })).toEqual([]);
  });
});

describe("suggestCrop", () => {
  const img = makeTable();
  const near = (a: number, b: number) => Math.abs(a - b) <= 4;

  it.each([0, 1, 2, 3, 4])("%i人目の名前をタップすると、その人の上下2段と見出しを返す", (i) => {
    const top = BOUNDARIES[i]!, bottom = BOUNDARIES[i + 1]!;
    const s = suggestCrop(img, { x: 120, y: bottom - 12 });
    expect(s).not.toBeNull();
    expect(near(s!.row.y, top)).toBe(true);
    expect(near(s!.row.y + s!.row.h - 1, bottom)).toBe(true);
    expect(near(s!.header.y, 100)).toBe(true);
    expect(near(s!.header.y + s!.header.h - 1, 160)).toBe(true);
    // 横範囲は表の左端から右端
    expect(s!.row.x).toBeLessThanOrEqual(42);
    expect(s!.row.x + s!.row.w - 1).toBeGreaterThanOrEqual(778);
    expect(s!.header.x).toBe(s!.row.x);
    expect(s!.header.w).toBe(s!.row.w);
  });

  it("名前の列の上段（職種名の文字の上）をタップしても同じ区画", () => {
    const s = suggestCrop(img, { x: 120, y: 285 });
    expect(near(s!.row.y, 276)).toBe(true);
    expect(near(s!.row.y + s!.row.h - 1, 334)).toBe(true);
  });

  it("表の外・画像の外のタップは null", () => {
    expect(suggestCrop(img, { x: 120, y: 550 })).toBeNull();
    expect(suggestCrop(img, { x: -1, y: 200 })).toBeNull();
    expect(suggestCrop(img, { x: 120, y: H })).toBeNull();
  });

  it("見出しの段をタップすると null（自分の行ではない）", () => {
    expect(suggestCrop(img, { x: 120, y: 140 })).toBeNull();
  });

  it("白紙では null", () => {
    expect(suggestCrop({ width: W, height: H, data: new Uint8Array(W * H).fill(240) }, { x: 120, y: 300 })).toBeNull();
  });
});

describe("同僚の行を見出しと取り違えない", () => {
  it("表の上端の線が写っていないと、1人目の行が見出しに見える。その上に縦線が並ぶので提案をやめる（null）", () => {
    const s = suggestCrop(makeTable({ noTopLine: true }), { x: 120, y: 334 - 12 });
    expect(s).toBeNull();
  });
});

describe("大きい画像（縮小して検出し、元の座標に戻す）", () => {
  // 合成の表を2.5倍に拡大した画像
  function enlarge(img: GrayImage, k: number): GrayImage {
    const w = img.width * k, h = img.height * k;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = img.data[Math.floor(y / k) * img.width + Math.floor(x / k)]!;
    return { width: w, height: h, data };
  }
  it("2.5倍の画像でも、等倍と同じ位置（の2.5倍）を返す", () => {
    const k = 2.5;
    const big = enlarge(makeTable(), k);
    const s = suggestCrop(big, { x: 120 * k, y: (334 - 12) * k });
    expect(s).not.toBeNull();
    expect(Math.abs(s!.row.y / k - 276)).toBeLessThanOrEqual(5);
    expect(Math.abs((s!.row.y + s!.row.h) / k - 334)).toBeLessThanOrEqual(5);
    expect(Math.abs(s!.header.y / k - 100)).toBeLessThanOrEqual(5);
  });
  it("shrinkGray は面積平均で縮小する", () => {
    const img = { width: 4, height: 2, data: new Uint8Array([0, 100, 200, 200, 0, 100, 200, 200]) };
    expect(Array.from(shrinkGray(img, 0.5).data)).toEqual([50, 200]);
  });
});
