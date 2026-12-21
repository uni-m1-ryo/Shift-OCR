import type { Legend, OcrResponse, YearMonth } from "@/domain/types";

export interface OcrInput {
  image: Uint8Array; // 端末で切り出し・縮小済みのJPEG（3MB以下）
  mimeType: "image/jpeg";
  hints: { legend?: Legend; yearMonthHint?: YearMonth };
}

/** 読み取りの差し替え口。mock / gemini（将来 O4: 自宅OCR） */
export interface OcrProvider {
  readonly name: string;
  read(input: OcrInput): Promise<OcrResponse>;
}
