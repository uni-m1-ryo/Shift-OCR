export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function normalizeRect({ x, y, w, h }: Rect): Rect {
  return { x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) };
}

export function clampRect(r: Rect, bounds: { width: number; height: number }): Rect {
  const rect = normalizeRect(r);
  const x = Math.max(0, Math.min(rect.x, bounds.width - 1));
  const y = Math.max(0, Math.min(rect.y, bounds.height - 1));
  return {
    x, y,
    w: Math.max(1, Math.min(bounds.width, rect.x + rect.w) - x),
    h: Math.max(1, Math.min(bounds.height, rect.y + rect.h) - y),
  };
}

export function isRectUsable(r: Rect, min = { w: 16, h: 8 }): boolean {
  const { w, h } = normalizeRect(r);
  return w >= min.w && h >= min.h;
}

interface ScaleOptions {
  maxWidth?: number;
  minWidth?: number;
  maxUpscale?: number;
}

export function chooseScale(
  sourceWidth: number,
  { maxWidth = 2400, minWidth = 1600, maxUpscale = 2 }: ScaleOptions = {},
): number {
  if (sourceWidth > maxWidth) return maxWidth / sourceWidth;
  if (sourceWidth < minWidth) return Math.min(minWidth / sourceWidth, maxUpscale);
  return 1;
}

interface Strip { sy: number; sh: number; dy: number; dh: number }

export interface StackPlan {
  width: number;
  height: number;
  scale: number;
  source: { x: number; w: number };
  header: Strip;
  row: Strip;
}

export function planStack(header: Rect, row: Rect, opts?: ScaleOptions): StackPlan {
  const a = normalizeRect(header);
  const b = normalizeRect(row);
  const x = Math.min(a.x, b.x);
  const w = Math.max(a.x + a.w, b.x + b.w) - x;
  const scale = chooseScale(w, opts);
  const strip = (r: Rect, dy: number): Strip => ({
    sy: r.y, sh: r.h, dy, dh: Math.max(1, Math.round(r.h * scale)),
  });
  const top = strip(a, 0);
  const bottom = strip(b, top.dh);
  return {
    width: Math.round(w * scale), height: top.dh + bottom.dh,
    scale, source: { x, w }, header: top, row: bottom,
  };
}

export function rotatedSize(width: number, height: number, degrees: number) {
  const radians = (degrees % 90) * Math.PI / 180;
  const c = Math.abs(Math.cos(radians));
  const s = Math.abs(Math.sin(radians));
  if (Math.trunc(degrees / 90) % 2) [width, height] = [height, width];
  return { width: Math.ceil(width * c + height * s), height: Math.ceil(width * s + height * c) };
}

export function checkResolution(width: number, height: number): {
  level: "ok" | "low" | "too_low"; message: string;
} {
  const longest = Math.max(width, height);
  if (longest < 1000) return { level: "too_low", message: "解像度が足りません。表に近づいて撮り直してください" };
  if (longest < 1600) return { level: "low", message: "解像度が低めです。読み取りに失敗しやすくなります" };
  return { level: "ok", message: "" };
}
