// 1タップ選択: 傾きを補正した画像で横罫線を検出し、タップした名前の行（上下2段）と日付見出しの枠を提案する。
// 考え方（docs/DESIGN.md「画像処理」）:
// - 横罫線は「上下に少し離れた画素より暗い」画素が横に多く並ぶ行。紙のたわみで1px単位では途切れるので上下1pxの幅を許す。
// - 1人分の上段・下段を分ける線は名前の列を横切らず、人と人の境界線だけが横切る。
//   だからタップした位置の左右（名前の列）を横切る線だけを見れば、その人の行の上端と下端が決まる。
// - 見出しは、その人の行から上へ、高さの揃った区画をたどった一番上の区画（表の最上段）。
import type { GrayImage } from "./skew";
import type { Rect } from "./geometry";

export interface GridOptions {
  /** 上下の比較に使う距離（px）。既定は画像の高さの約0.4%（最小3） */
  offset?: number;
  /** この値だけ上下より暗ければ「暗い」とみなす */
  contrast?: number;
  /** 横線とみなす暗い画素の割合（最大の行に対する比） */
  lineRatio?: number;
}

export interface CropSuggestion {
  header: Rect;
  row: Rect;
  /** 0〜1。区画の高さの揃い方と線の数から出す目安 */
  confidence: number;
}

export function darkMap(img: GrayImage, d: number, contrast: number): Uint8Array {
  const { width: W, height: H, data } = img;
  const dark = new Uint8Array(W * H);
  for (let y = d; y < H - d; y++) {
    const row = y * W, up = (y - d) * W, dn = (y + d) * W;
    for (let x = 0; x < W; x++) {
      const v = data[row + x]!;
      const ref = Math.max(data[up + x]!, data[dn + x]!);
      if (v < ref - contrast) dark[row + x] = 1;
    }
  }
  return dark;
}

/** (y-k..y+k) のどこかが暗い画素の数を [xa, xb] の範囲で数え、割合を返す */
function bandRatio(dark: Uint8Array, W: number, H: number, y: number, k: number, xa: number, xb: number): number {
  const y0 = Math.max(0, y - k), y1 = Math.min(H - 1, y + k);
  let hit = 0;
  for (let x = xa; x <= xb; x++) {
    for (let yy = y0; yy <= y1; yy++) {
      if (dark[yy * W + x]) { hit++; break; }
    }
  }
  return hit / Math.max(1, xb - xa + 1);
}

/** [xa, xb] の範囲で、(y-k..y+k) に暗い画素がある列が続く最長の長さ。maxGap 以下の切れ目は続きとみなす */
function longestRun(dark: Uint8Array, W: number, H: number, y: number, k: number, xa: number, xb: number, maxGap: number): number {
  const y0 = Math.max(0, y - k), y1 = Math.min(H - 1, y + k);
  let best = 0, start = -1, gap = 0;
  for (let x = xa; x <= xb + 1; x++) {
    let on = false;
    if (x <= xb) for (let yy = y0; yy <= y1 && !on; yy++) on = dark[yy * W + x] === 1;
    if (on) {
      if (start < 0) start = x;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > maxGap || x > xb) {
        best = Math.max(best, x - gap - start + 1);
        start = -1;
        gap = 0;
      }
    }
  }
  return best;
}

function resolveOptions(img: GrayImage, opts?: GridOptions) {
  return {
    d: opts?.offset ?? Math.max(3, Math.round(img.height * 0.004)),
    contrast: opts?.contrast ?? 25,
    lineRatio: opts?.lineRatio ?? 0.45,
  };
}

/** 横罫線の y 座標（昇順）。近い線（4px以内）は1本にまとめる */
export function detectHorizontalLines(img: GrayImage, opts?: GridOptions): number[] {
  const { width: W, height: H } = img;
  if (W < 8 || H < 8) return [];
  const { d, contrast, lineRatio } = resolveOptions(img, opts);
  const dark = darkMap(img, d, contrast);
  const ratio = new Float64Array(H);
  let max = 0;
  for (let y = 1; y < H - 1; y++) {
    ratio[y] = bandRatio(dark, W, H, y, 1, 0, W - 1);
    if (ratio[y]! > max) max = ratio[y]!;
  }
  if (max < 0.15) return [];
  const th = max * lineRatio;
  const lines: number[] = [];
  let start = -1;
  for (let y = 0; y <= H; y++) {
    const on = y < H && ratio[y]! >= th;
    if (on && start < 0) start = y;
    if (!on && start >= 0) {
      const center = Math.round((start + y - 1) / 2);
      const last = lines[lines.length - 1];
      // 近い2本（二重線など）は先の1本を残す。平均すると2本の間（インクの無い所）を指してしまい、
      // 名前の列を横切る判定に失敗する（実例: 縮小した画像で表の上端の二重線が y=181 に化けた）。
      if (last === undefined || center - last > 4) lines.push(center);
      start = -1;
    }
  }
  return lines;
}

/** 線の y で、暗い画素が続く範囲（左端・右端）。8pxまでの切れ目は許す */
function lineExtent(dark: Uint8Array, W: number, H: number, y: number): { left: number; right: number } | null {
  let best: { left: number; right: number } | null = null;
  let runStart = -1, gap = 0;
  for (let x = 0; x <= W; x++) {
    const on = x < W && bandRatio(dark, W, H, y, 2, x, x) > 0;
    if (on) {
      if (runStart < 0) runStart = x;
      gap = 0;
    } else if (runStart >= 0 && (++gap > 8 || x === W)) {
      const right = x - gap;
      if (!best || right - runStart > best.right - best.left) best = { left: runStart, right };
      runStart = -1;
      gap = 0;
    }
  }
  return best;
}

/**
 * 行の境界は一定の間隔で並ぶ。間隔の中央値の6割より近い線（細かい文字の並び、二重線の2本目）は捨てる。
 * 実例: 職種名の文字列（境界の14px下）と、表の下端の二重線（7px間隔）がこれで消える。
 */
export function dropCloseLines(lines: number[]): number[] {
  if (lines.length < 3) return lines;
  const gaps = lines.slice(1).map((y, i) => y - lines[i]!).filter((g) => g >= 10).sort((a, b) => a - b);
  if (!gaps.length) return lines;
  const period = gaps[Math.floor(gaps.length / 2)]!;
  const kept = [lines[0]!];
  for (const y of lines.slice(1)) {
    if (y - kept[kept.length - 1]! >= period * 0.6) kept.push(y);
  }
  return kept;
}

/** 検出に使う大きさ（長辺）。実画像で、長辺900〜1950pxなら安定し、それより大きいと失敗した（scripts/grid-scales.ts） */
export const DETECT_LONG_SIDE = 1200;

/** 面積平均で縮小する（factor < 1） */
export function shrinkGray(img: GrayImage, factor: number): GrayImage {
  const w = Math.max(1, Math.round(img.width * factor)), h = Math.max(1, Math.round(img.height * factor));
  const out = new Uint8Array(w * h);
  const sx = img.width / w, sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let sum = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += img.data[yy * img.width + xx]!; n++; }
      out[y * w + x] = Math.round(sum / n);
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * 名前の位置 tap をもとに、見出しの枠と、その人の行の枠を提案する。
 * img は傾きを補正済みであること。見つからなければ null（手動選択に戻す）。
 * 大きい画像は長辺 DETECT_LONG_SIDE に縮小して検出し、枠は元の座標に戻して返す。
 */
export function suggestCrop(img: GrayImage, tap: { x: number; y: number }, opts?: GridOptions): CropSuggestion | null {
  if (tap.x < 0 || tap.y < 0 || tap.x >= img.width || tap.y >= img.height) return null;
  const long = Math.max(img.width, img.height);
  if (long <= DETECT_LONG_SIDE * 1.1) return detect(img, tap, opts);
  const f = DETECT_LONG_SIDE / long;
  const small = shrinkGray(img, f);
  const s = detect(small, { x: tap.x * f, y: tap.y * f }, opts);
  if (!s) return null;
  const back = (r: Rect): Rect => {
    const x = Math.max(0, Math.floor(r.x / f)), y = Math.max(0, Math.floor(r.y / f));
    return { x, y, w: Math.min(img.width - x, Math.ceil(r.w / f)), h: Math.min(img.height - y, Math.ceil(r.h / f)) };
  };
  return { header: back(s.header), row: back(s.row), confidence: s.confidence };
}

/**
 * 見出しの上端の確かめ: 本物の見出しの上（表の外）には表の縦線が無い。
 * 人の行を見出しと取り違えたときは、その上（本物の見出し）に縦線が並ぶ。
 * 上端の少し上の帯で、縦に続く暗い線を持つ列の数を数える。
 */
function verticalLinesAbove(img: GrayImage, top: number, left: number, right: number, band: number, d: number, contrast: number): number {
  const { width: W, data } = img;
  const y1 = top - 3, y0 = Math.max(0, y1 - band);
  if (y1 - y0 < 3) return 0;
  const isEdge = (x: number, y: number) => {
    const v = data[y * W + x]!;
    return v < Math.max(data[y * W + x - d]!, data[y * W + x + d]!) - contrast;
  };
  let columns = 0, prev = false;
  for (let x = Math.max(d, left); x <= Math.min(W - 1 - d, right); x++) {
    let hit = 0;
    for (let y = y0; y < y1; y++) if (isEdge(x, y) || isEdge(x - 1, y) || isEdge(x + 1, y)) hit++;
    const line = hit >= (y1 - y0) * 0.8;
    if (line && !prev) columns++; // 隣り合う列は1本と数える
    prev = line;
  }
  return columns;
}

function detect(img: GrayImage, tap: { x: number; y: number }, opts?: GridOptions): CropSuggestion | null {
  const { width: W, height: H } = img;
  if (tap.x < 0 || tap.y < 0 || tap.x >= W || tap.y >= H) return null;
  const lines = detectHorizontalLines(img, opts);
  if (lines.length < 3) return null;
  const { d, contrast } = resolveOptions(img, opts);
  const dark = darkMap(img, d, contrast);

  // タップの左右（名前の列）を横切る線だけを残す。見出しの下端の線は薄いことがある（実例で0.49）ので緩めに。
  const half = Math.max(20, Math.round(W * 0.04));
  const xa = Math.max(0, Math.round(tap.x - half)), xb = Math.min(W - 1, Math.round(tap.x + half));
  const raw = lines.filter((y) => bandRatio(dark, W, H, y, 2, xa, xb) >= 0.45);
  const crossing = dropCloseLines(raw);

  const below = crossing.findIndex((y) => y > tap.y);
  if (below <= 0) return null; // タップの上か下に境界が無い
  const rowTop = crossing[below - 1]!, rowBottom = crossing[below]!;
  const rowH = rowBottom - rowTop;
  if (rowH < 8) return null;

  // 上へ、高さが揃った区画（±35%）をたどる。一番上の区画が見出し
  const similar = (h: number) => Math.abs(h - rowH) <= rowH * 0.35;
  let topIdx = below - 1; // 区画 [crossing[topIdx], crossing[topIdx+1]] の上端の添字
  let regular = 1;
  while (topIdx > 0 && similar(crossing[topIdx]! - crossing[topIdx - 1]!)) {
    topIdx--;
    regular++;
  }
  // 自分の行が表の最上段にある（＝見出しが見つからない）なら提案しない
  if (topIdx === below - 1) return null;
  const headerTop = crossing[topIdx]!, headerBottom = crossing[topIdx + 1]!;

  // 下にも揃った区画が続くか（確信度の材料）
  for (let i = below; i + 1 < crossing.length && similar(crossing[i + 1]! - crossing[i]!); i++) regular++;

  // 横範囲: 見出しの上端の線と、自分の行の下端の線の広い方
  const e1 = lineExtent(dark, W, H, headerTop);
  const e2 = lineExtent(dark, W, H, rowBottom);
  const extents = [e1, e2].filter((e): e is { left: number; right: number } => e !== null && e.right - e.left > W * 0.3);
  if (!extents.length) return null;
  const left = Math.max(0, Math.min(...extents.map((e) => e.left)) - 2);
  const right = Math.min(W - 1, Math.max(...extents.map((e) => e.right)) + 2);

  // 見出しの上に表の縦線が並んでいれば、見出しではなく人の行を選んでいる。同僚の行を送らないよう提案をやめる
  const band = Math.max(4, Math.round(rowH * 0.25));
  if (verticalLinesAbove(img, headerTop, left, right, band, d, contrast) >= 8) return null;

  const pad = 2;
  const rect = (top: number, bottom: number): Rect => {
    const y = Math.max(0, top - pad);
    return { x: left, y, w: right - left + 1, h: Math.min(H - 1, bottom + pad) - y + 1 };
  };
  const confidence = Math.min(1, regular / 6) * (extents.length === 2 ? 1 : 0.8);
  return { header: rect(headerTop, headerBottom), row: rect(rowTop, rowBottom), confidence };
}
