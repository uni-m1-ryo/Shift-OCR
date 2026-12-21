// 指定の線が、タップ位置の左右（名前の列）をどれだけ横切るかを調べる（grid.ts の調整用）。
import sharp from "sharp";
import { darkMap } from "../src/lib/image/grid";
const [f, rx, ys] = process.argv.slice(2);
const { data, info } = await sharp(f!).greyscale().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const d = Math.max(3, Math.round(H * 0.004));
const dark = darkMap({ width: W, height: H, data }, d, 25);
const x = Number(rx) * W, half = Math.max(20, Math.round(W * 0.04));
for (const y of ys!.split(",").map(Number)) {
  const row: string[] = [];
  for (let k = -3; k <= 3; k++) {
    let c = 0; for (let xx = Math.round(x - half); xx <= Math.round(x + half); xx++) c += dark[(y + k) * W + xx]!;
    row.push((c / (2 * half + 1)).toFixed(2));
  }
  console.log(`y=${y} d=${d} rows y-3..y+3:`, row.join(" "));
}
