export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export async function encodeUnderLimit(
  encode: (quality: number) => Promise<Uint8Array>,
  { maxBytes = MAX_UPLOAD_BYTES, qualities = [0.92, 0.85, 0.75, 0.65, 0.5] }:
    { maxBytes?: number; qualities?: number[] } = {},
): Promise<{ bytes: Uint8Array; quality: number }> {
  for (const quality of [...qualities].sort((a, b) => b - a)) {
    const bytes = await encode(quality);
    if (bytes.length <= maxBytes) return { bytes, quality };
  }
  throw new Error("画像を3MB以下にできません");
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
