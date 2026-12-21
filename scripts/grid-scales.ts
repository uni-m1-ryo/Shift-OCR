// 1タップ選択が画像の大きさに左右されないかを確かめる。傾き補正済みの画像を何段階かに縮小・拡大し、
// 各人の名前をタップしたときの行と見出しが、等倍のときと同じ位置（比率）になるかを見る。
// 実行: npx tsx scripts/grid-scales.ts <傾き補正済みPNG>
import sharp from "sharp";
import { suggestCrop } from "../src/lib/image/grid";
const f = process.argv[2]!;
const base = await sharp(f).metadata();
// 等倍での各人の区画の下段（名前の位置）の y（1125×1490 の画像での値）
const TAPS = [325, 385, 440, 500, 560, 615, 675, 733, 790, 845, 903, 958];
const HEADER = [220, 284]; // 等倍の見出し（上端・下端）
let bad = 0;
for (const scale of [0.5, 0.6, 0.7, 0.81, 0.9, 1, 1.3, 1.8, 2.4]) {
  const w = Math.round(base.width! * scale);
  const { data, info } = await sharp(f).resize({ width: w }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const img = { width: info.width, height: info.height, data };
  const k = info.height / base.height!;
  const res = TAPS.map((ty) => {
    const s = suggestCrop(img, { x: 165 * k, y: ty * k });
    if (!s) return "null";
    const ok = Math.abs(s.header.y / k - HEADER[0]!) <= 6 && Math.abs((s.header.y + s.header.h) / k - HEADER[1]!) <= 6 && s.row.y / k < ty && (s.row.y + s.row.h) / k > ty;
    if (!ok) bad++;
    return ok ? "ok" : `NG(h=${Math.round(s.header.y / k)}..${Math.round((s.header.y + s.header.h) / k)})`;
  });
  console.log(`${info.width}x${info.height}`.padEnd(10), res.join(" "));
}
console.log(bad ? `NG ${bad}` : "all ok");
