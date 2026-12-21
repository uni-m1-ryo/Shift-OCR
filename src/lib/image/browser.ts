import { rotatedSize, type Rect, type StackPlan } from "./geometry";
import type { GrayImage } from "./skew";

export async function loadImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("この画像形式は読み込めません。JPEG または PNG で選んでください");
  }
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を描画できません。");
  return ctx;
}

function whiteCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = context(canvas);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

export function drawScaled(src: CanvasImageSource, w: number, h: number, maxLong: number) {
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const ctx = whiteCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  ctx.drawImage(src, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx.canvas;
}

export function rotateCanvas(src: HTMLCanvasElement, degrees: number) {
  const { width, height } = rotatedSize(src.width, src.height, degrees);
  const ctx = whiteCanvas(width, height);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(degrees * Math.PI / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return ctx.canvas;
}

export function toGray(canvas: HTMLCanvasElement): GrayImage {
  const { width, height } = canvas;
  const rgba = context(canvas).getImageData(0, 0, width, height).data;
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = .299 * rgba[j]! + .587 * rgba[j + 1]! + .114 * rgba[j + 2]!;
  }
  return { width, height, data };
}

export function renderStack(src: HTMLCanvasElement, plan: StackPlan, bounds?: { header: Rect; row: Rect }) {
  const ctx = whiteCanvas(plan.width, plan.height);
  // 共通の横軸を保ち、各枠の左右の余白は白のままにする。
  const scale = plan.width / plan.source.w;
  for (const key of ["header", "row"] as const) {
    const { sy, sh, dy, dh } = plan[key];
    const { x, w } = bounds?.[key] ?? plan.source;
    ctx.drawImage(src, x, sy, w, sh, (x - plan.source.x) * scale, dy, w * scale, dh);
  }
  return ctx.canvas;
}

export async function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("JPEGに変換できません。");
  return new Uint8Array(await blob.arrayBuffer());
}
