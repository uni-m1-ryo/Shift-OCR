// 既に傾き補正済みの画像に suggestCrop をかける（ブラウザで作った画像の再現用）。
// 実行: npx tsx scripts/grid-on-image.ts <png> <relX> <relY>
import sharp from "sharp";
import { detectHorizontalLines, suggestCrop } from "../src/lib/image/grid";
const [f, rx, ry] = process.argv.slice(2);
const { data, info } = await sharp(f!).greyscale().raw().toBuffer({ resolveWithObject: true });
const img = { width: info.width, height: info.height, data };
const tap = { x: Number(rx) * info.width, y: Number(ry) * info.height };
console.log("size", info.width, info.height, "tap", tap);
console.log("lines", detectHorizontalLines(img).filter((y) => y > 150 && y < 1050).join(" "));
const s = suggestCrop(img, tap);
console.log(s && { header: [s.header.y, s.header.y + s.header.h - 1], row: [s.row.y, s.row.y + s.row.h - 1], conf: s.confidence });
