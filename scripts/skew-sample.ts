// テスト画像の傾き推定と解像度判定を確認する。実行: npx tsx scripts/skew-sample.ts <画像>...
import sharp from "sharp";
import { estimateSkewDegrees } from "../src/lib/image/skew";
import { checkResolution } from "../src/lib/image/geometry";

for (const f of process.argv.slice(2)) {
  const { data, info } = await sharp(f).greyscale().raw().toBuffer({ resolveWithObject: true });
  const t = Date.now();
  const skew = estimateSkewDegrees({ width: info.width, height: info.height, data });
  console.log(f.split("/").pop()?.slice(0, 12), `${info.width}x${info.height}`, skew, `${Date.now() - t}ms`, checkResolution(info.width, info.height).level);
}
