// 1タップ選択の確認: 傾き補正 → 名前の位置をタップしたとして suggestCrop → 枠を表示し、切り出し画像を保存。
// 実行: npx tsx scripts/grid-sample.ts <画像> <tapX> <tapY>[,<tapY>...] [出力.jpg]
// tap の座標は「傾き補正後の画像」の座標。
import sharp from "sharp";
import { estimateSkewDegrees } from "../src/lib/image/skew";
import { suggestCrop } from "../src/lib/image/grid";
import { planStack } from "../src/lib/image/geometry";

const [input, tx, tys, output] = process.argv.slice(2);
if (!input || !tx || !tys) throw new Error("usage: <image> <tapX> <tapY,...> [out.jpg]");
const g = await sharp(input).greyscale().raw().toBuffer({ resolveWithObject: true });
const skew = estimateSkewDegrees({ width: g.info.width, height: g.info.height, data: g.data });
const rotated = await sharp(input).rotate(skew.angle, { background: "#fff" }).png().toBuffer();
const { data, info } = await sharp(rotated).greyscale().raw().toBuffer({ resolveWithObject: true });
const img = { width: info.width, height: info.height, data };
console.log(`skew ${skew.angle}° size ${info.width}x${info.height}`);

let last = null as ReturnType<typeof suggestCrop>;
for (const ty of tys.split(",").map(Number)) {
  const t0 = Date.now();
  last = suggestCrop(img, { x: Number(tx), y: ty });
  const s = last ? `header y=${last.header.y}..${last.header.y + last.header.h - 1} row y=${last.row.y}..${last.row.y + last.row.h - 1} x=${last.row.x}..${last.row.x + last.row.w - 1} conf=${last.confidence.toFixed(2)}` : "null";
  console.log(`tap y=${ty}: ${s} (${Date.now() - t0}ms)`);
}
if (output && last) {
  const plan = planStack(last.header, last.row);
  const part = (sy: number, sh: number, dh: number) =>
    sharp(rotated).extract({ left: plan.source.x, top: sy, width: plan.source.w, height: sh }).resize({ width: plan.width, height: dh, fit: "fill" }).toBuffer();
  const [h, r] = await Promise.all([part(plan.header.sy, plan.header.sh, plan.header.dh), part(plan.row.sy, plan.row.sh, plan.row.dh)]);
  const stacked = await sharp({ create: { width: plan.width, height: plan.height, channels: 3, background: "#fff" } })
    .composite([{ input: h, top: plan.header.dy, left: 0 }, { input: r, top: plan.row.dy, left: 0 }]).png().toBuffer();
  await sharp(stacked).jpeg({ quality: 90 }).toFile(output);
  console.log("wrote", output, plan.width, "x", plan.height);
}
