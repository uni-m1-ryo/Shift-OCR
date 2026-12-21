import type { OcrResponse } from "@/domain/types";
import type { OcrInput, OcrProvider } from "@/ports/ocr";
import sample from "../../../tests/fixtures/sample-2026-12.json";

interface MockOcrOptions {
  delayMs?: number;
  failTimes?: number;
  response?: OcrResponse;
}

export class MockOcrProvider implements OcrProvider {
  readonly name = "mock";
  private calls = 0;

  constructor(private readonly options: MockOcrOptions = {}) {}

  async read(_input: OcrInput): Promise<OcrResponse> {
    const { delayMs, failTimes = 0, response = sample as OcrResponse } = this.options;
    const call = ++this.calls;
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    if (call <= failTimes) throw new Error("モックOCRの読み取り失敗");
    return structuredClone(response);
  }
}
