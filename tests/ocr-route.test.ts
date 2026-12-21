import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MockAuth } from "@/adapters/auth/mock";
import { MockOcrProvider } from "@/adapters/ocr/mock";
import { MemoryUsageCounter } from "@/adapters/usage/memory";
import { POST } from "@/app/api/ocr/route";
import { getAuth, getOcrLimits, getOcrProviders, getUsageCounter } from "@/config";

vi.mock("@/config", () => ({
  getAuth: vi.fn(),
  getOcrLimits: vi.fn(),
  getOcrProviders: vi.fn(),
  getUsageCounter: vi.fn(),
}));

const url = "http://localhost/api/ocr";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const limits = { enabled: true, perUser: 20, global: 50 };
const primary = new MockOcrProvider();
const fallback = new MockOcrProvider();
let counter: MemoryUsageCounter;

beforeEach(() => {
  vi.clearAllMocks();
  counter = new MemoryUsageCounter();
  vi.spyOn(counter, "tryConsume");
  vi.spyOn(primary, "read");
  vi.spyOn(fallback, "read");
  vi.mocked(getAuth).mockReturnValue(new MockAuth());
  vi.mocked(getOcrLimits).mockReturnValue(limits);
  vi.mocked(getUsageCounter).mockReturnValue(counter);
  vi.mocked(getOcrProviders).mockReturnValue([primary]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function request(edit?: (form: FormData) => void) {
  const form = new FormData();
  form.set("image", new File([jpeg], "test.jpg", { type: "image/jpeg" }));
  edit?.(form);
  return new Request(url, { method: "POST", body: form, headers: { origin: "http://localhost" } });
}

it("別のサイトからの送信と Origin の無い送信は403で、回数を使わない", async () => {
  for (const origin of ["https://evil.example", null]) {
    const req = request();
    if (origin) req.headers.set("origin", origin); else req.headers.delete("origin");
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  }
  expect(counter.tryConsume).not.toHaveBeenCalled();
});

function checkHeaders(res: Response) {
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
}

async function checkError(req: Request, status: number, error: string) {
  const res = await POST(req);
  expect(res.status).toBe(status);
  checkHeaders(res);
  expect(await res.json()).toEqual({ error });
}

it("JPEGと年月を渡し、検証した月を返す", async () => {
  const res = await POST(request(form => form.set("yearMonth", "2026-12")));
  expect(res.status).toBe(200);
  checkHeaders(res);
  expect(await res.json()).toMatchObject({ months: [{ year_month: "2026-12" }] });
  expect(primary.read).toHaveBeenCalledWith({
    image: jpeg, mimeType: "image/jpeg", hints: { yearMonthHint: "2026-12" },
  });
  expect(counter.tryConsume).toHaveBeenCalledWith(
    "mock-user", new Date().toISOString().slice(0, 10), { perUser: 20, global: 50 },
  );
});

it("緊急停止時は認証前に終了する", async () => {
  vi.mocked(getOcrLimits).mockReturnValue({ ...limits, enabled: false });
  await checkError(request(), 503, "ocr_disabled");
  expect(getAuth).not.toHaveBeenCalled();
  expect(primary.read).not.toHaveBeenCalled();
});

it("未ログインならサイズ判定より先に拒否する", async () => {
  const req = request();
  req.headers.set("x-mock-user", "none");
  req.headers.set("Content-Length", "5000000");
  await checkError(req, 401, "unauthorized");
  expect(req.bodyUsed).toBe(false);
});

it("Content-Lengthが4MB超なら本文を読まない", async () => {
  const req = request();
  req.headers.set("Content-Length", String(4 * 1024 * 1024 + 1));
  await checkError(req, 413, "too_large");
  expect(req.bodyUsed).toBe(false);
  expect(counter.tryConsume).not.toHaveBeenCalled();
});

it("フォーム解析失敗は400", async () => {
  await checkError(new Request(url, { method: "POST", body: "invalid", headers: { origin: "http://localhost" } }), 400, "bad_request");
});

it.each<[string, (form: FormData) => void, number, string]>([
  ["3MB超", form => form.set("image", new Blob([new Uint8Array(3 * 1024 * 1024 + 1)],
    { type: "image/jpeg" })), 413, "too_large"],
  ["PNG", form => form.set("image", new Blob([jpeg], { type: "image/png" })), 415, "unsupported_media_type"],
  ["JPEG偽装", form => form.set("image", new Blob(["abc"], { type: "image/jpeg" })), 415, "unsupported_media_type"],
  ["画像なし", form => form.delete("image"), 400, "bad_request"],
  ["画像が文字列", form => form.set("image", "text"), 400, "bad_request"],
  ["不正な年月", form => form.set("yearMonth", "2026-13"), 400, "bad_request"],
  ["空の年月", form => form.set("yearMonth", ""), 400, "bad_request"],
  ["年月がファイル", form => form.set("yearMonth", new Blob()), 400, "bad_request"],
])("%s は回数を消費せず拒否する", async (_, edit, status, error) => {
  await checkError(request(edit), status, error);
  expect(counter.tryConsume).not.toHaveBeenCalled();
  expect(primary.read).not.toHaveBeenCalled();
});

it("上限0ならOCRを呼ばない", async () => {
  vi.mocked(getOcrLimits).mockReturnValue({ ...limits, perUser: 0 });
  await checkError(request(), 429, "rate_limited");
  expect(primary.read).not.toHaveBeenCalled();
});

it("例外後は予備で再試行し、両方を数える", async () => {
  vi.mocked(getOcrProviders).mockReturnValue([primary, fallback]);
  vi.mocked(primary.read).mockRejectedValueOnce(new Error());
  expect((await POST(request())).status).toBe(200);
  expect(primary.read).toHaveBeenCalledTimes(1);
  expect(fallback.read).toHaveBeenCalledTimes(1);
  expect(counter.tryConsume).toHaveBeenCalledTimes(2);
});

it("予備がなく検証に2回失敗すると502", async () => {
  vi.mocked(primary.read).mockResolvedValue({ months: [] });
  await checkError(request(), 502, "ocr_failed");
  expect(primary.read).toHaveBeenCalledTimes(2);
  expect(counter.tryConsume).toHaveBeenCalledTimes(2);
});

it("再試行の枠がなければ1回で打ち切る", async () => {
  vi.mocked(getOcrLimits).mockReturnValue({ ...limits, perUser: 1 });
  vi.mocked(primary.read).mockRejectedValueOnce(new Error());
  await checkError(request(), 502, "ocr_failed");
  expect(primary.read).toHaveBeenCalledTimes(1);
  expect(counter.tryConsume).toHaveBeenCalledTimes(2);
});

it("同一ユーザーの並行30件のうち20件だけ読み取る", async () => {
  const responses = await Promise.all(Array.from({ length: 30 }, () => POST(request())));
  expect(responses.filter(r => r.status === 200)).toHaveLength(20);
  expect(responses.filter(r => r.status === 429)).toHaveLength(10);
  expect(primary.read).toHaveBeenCalledTimes(20);
});

it("例外の詳細を応答にもログにも出さない", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(primary.read).mockRejectedValue(new Error("secret-marker"));
  await checkError(request(), 502, "ocr_failed");
  expect(primary.read).toHaveBeenCalledTimes(2);
  expect(log).not.toHaveBeenCalled();
});
