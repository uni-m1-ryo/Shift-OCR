import type { YearMonth } from "@/domain/types";
import type { Rect } from "./image/geometry";

type Size = { width: number; height: number };
export type Crop = { header: Rect; row: Rect };
export const LAST_CROP_KEY = "shiftocr:lastCrop";

export function defaultRects(width: number, height: number): Crop {
  const size = { width, height };
  return {
    header: fromRelative({ x: .05, y: .15, w: .9, h: .05 }, size),
    row: fromRelative({ x: .05, y: .4, w: .9, h: .06 }, size),
  };
}

export function toRelative({ x, y, w, h }: Rect, { width, height }: Size): Rect {
  return { x: x / width, y: y / height, w: w / width, h: h / height };
}

export function fromRelative({ x, y, w, h }: Rect, { width, height }: Size): Rect {
  return { x: x * width, y: y * height, w: w * width, h: h * height };
}

export function ocrErrorMessage(status: number | "network"): string {
  switch (status) {
    case 401: return "ログインが必要です。";
    case 413: return "画像が大きすぎます。自動で縮小して再送するのは1回までです。範囲を狭めてください。";
    case 415: return "送信できる画像はJPEGのみです。";
    case 429: return "今日の読み取り回数の上限に達しました。明日もう一度お試しください。";
    case 502: return "読み取りに失敗しました。明るい場所で真上から、表全体が入るように撮り直してください。";
    case 503: return "読み取りを一時停止中です。時間をおいてお試しください。";
    case "network": return "オフラインまたは通信エラーです。保存済みの下書きは端末に残ります。接続を確認してください。";
    default: return "予期しないエラーが発生しました。もう一度お試しください。";
  }
}

export function defaultYearMonth(now: Date): YearMonth {
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0");
}

function validRect(value: unknown): value is Rect {
  if (!value || typeof value !== "object") return false;
  const { x, y, w, h } = value as Rect;
  return [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 &&
    w > 0 && h > 0 && x + w <= 1 && y + h <= 1;
}

export function parseLastCrop(json: string | null): Crop | null {
  if (!json) return null;
  try {
    const { header, row } = JSON.parse(json);
    return validRect(header) && validRect(row) ? { header, row } : null;
  } catch {
    return null;
  }
}
