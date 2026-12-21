// テスト画像から「日付見出し＋指定の1人2段の行」を切り出して縦に並べ、JPEGで保存する。
// 使い方: npx tsx scripts/crop-sample.ts <入力> <出力> <見出しtop,bottom> <行top,bottom> [left,right] [deg]
import sharp from "sharp";

const [input, output, hdr, row, lr = "90,1000", deg = "0"] = process.argv.slice(2);
if (!input || !output || !hdr || !row) throw new Error("usage: input output hdrTop,hdrBottom rowTop,rowBottom [left,right]");
const nums = (s: string, n: number): number[] => {
  const v = s.split(",").map(Number);
  if (v.length !== n || v.some(Number.isNaN)) throw new Error(`bad range: ${s}`);
  return v;
};
const [ht, hb] = nums(hdr, 2) as [number, number];
const [rt, rb] = nums(row, 2) as [number, number];
const [l, r] = nums(lr, 2) as [number, number];
const w = r - l;

// 傾き補正（度。時計回りが正）。本番では端末側で自動検出する（DESIGN.md T5）。
const upright = await sharp(input).rotate(Number(deg), { background: "#fff" }).png().toBuffer();
const part = (top: number, bottom: number) =>
  sharp(upright).extract({ left: l, top, width: w, height: bottom - top }).toBuffer();

const [h, b] = await Promise.all([part(ht, hb), part(rt, rb)]);
const stacked = await sharp({ create: { width: w, height: hb - ht + rb - rt, channels: 3, background: "#fff" } })
  .composite([{ input: h, top: 0, left: 0 }, { input: b, top: hb - ht, left: 0 }])
  .png()
  .toBuffer();
await sharp(stacked).resize({ width: w * 2 }).jpeg({ quality: 90 }).toFile(output);
console.log("wrote", output);
