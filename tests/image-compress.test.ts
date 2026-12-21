import { expect, test, vi } from "vitest";
import { encodeUnderLimit, isJpeg, MAX_UPLOAD_BYTES } from "../src/lib/image/compress";

test("上限ちょうどで終了する", async () => {
  expect(MAX_UPLOAD_BYTES).toBe(3 * 1024 * 1024);
  const encode = vi.fn(async (q: number) => new Uint8Array(Math.round(q * 100)));
  const result = await encodeUnderLimit(encode, { maxBytes: 75 });
  expect(result.quality).toBe(0.75);
  expect(result.bytes.length).toBe(75);
  expect(encode.mock.calls.flat()).toEqual([0.92, 0.85, 0.75]);
});

test("指定品質を降順で試し、全部超えたら失敗する", async () => {
  const encode = vi.fn(async () => new Uint8Array(2));
  const qualities = [0.4, 0.9];
  await expect(encodeUnderLimit(encode, { qualities, maxBytes: 1 }))
    .rejects.toThrow("画像を3MB以下にできません");
  expect(encode.mock.calls.flat()).toEqual([0.9, 0.4]);
  expect(qualities).toEqual([0.4, 0.9]);
});

test("エンコード例外を保持する", async () => {
  const error = new Error("encode");
  await expect(encodeUnderLimit(async () => { throw error; })).rejects.toBe(error);
});

test("JPEGの先頭3バイトを確認する", () => {
  expect(isJpeg(Uint8Array.of(255, 216, 255, 224))).toBe(true);
  expect(isJpeg(Uint8Array.of(255, 216))).toBe(false);
  expect(isJpeg(Uint8Array.of(255, 216, 0))).toBe(false);
});
