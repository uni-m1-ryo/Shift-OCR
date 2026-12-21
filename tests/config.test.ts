import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_GEMINI_MODEL } from "@/adapters/ocr/gemini";
import { getAuth, getCalendarExporter, getOcrLimits, getOcrProviders, getRepository, getRepositoryFor, getUsageCounter } from "@/config";
import { NeonUsageCounter } from "@/adapters/usage/neon";
import * as db from "@/lib/server/db";

beforeEach(() => {
  vi.stubEnv("OCR_PROVIDER", "mock");
  vi.stubEnv("NODE_ENV", "test");
  for (const key of [
    "DATA_BACKEND", "CALENDAR_BACKEND", "AUTH_BACKEND", "GEMINI_API_KEY", "GEMINI_MODEL", "MOCK_OCR_SAMPLE", "INITIAL_LEGEND_JSON",
    "OCR_ENABLED", "OCR_DAILY_LIMIT_PER_USER", "OCR_DAILY_LIMIT_GLOBAL",
  ]) vi.stubEnv(key, undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("memory は共有し、neon は利用者ごとに保存先を作る", () => {
  const memory = getRepository();
  const usage = getUsageCounter();
  expect(getRepositoryFor("a")).toBe(memory);
  expect(getRepositoryFor("b")).toBe(memory);
  vi.spyOn(db, "getPool").mockReturnValue({} as ReturnType<typeof db.getPool>);
  vi.stubEnv("DATA_BACKEND", "neon");
  for (const backend of [undefined, "mock", "unknown"]) {
    vi.stubEnv("AUTH_BACKEND", backend);
    expect(() => getRepositoryFor("a")).toThrow("AUTH_BACKEND=better-auth");
  }
  vi.stubEnv("AUTH_BACKEND", "better-auth");
  for (const data of [undefined, "memory", "unknown"]) {
    vi.stubEnv("DATA_BACKEND", data);
    expect(() => getRepositoryFor("a")).toThrow("DATA_BACKEND=neon");
  }
  vi.stubEnv("DATA_BACKEND", "neon");
  expect(getRepositoryFor("a").name).toBe("neon");
  expect(getRepositoryFor("a")).not.toBe(getRepositoryFor("b"));
  expect(getUsageCounter()).toBeInstanceOf(NeonUsageCounter);
  expect(getRepository()).toBe(memory);
  vi.stubEnv("DATA_BACKEND", "memory");
  expect(getUsageCounter()).toBe(usage);
});

it("OCRは未設定・不明値でもmock", () => {
  for (const value of ["mock", undefined, "unknown"]) {
    vi.stubEnv("OCR_PROVIDER", value);
    expect(getOcrProviders()).toMatchObject([{ name: "mock" }]);
  }
});

it("Geminiはキーを必須とし、生成したプロバイダーにキーを露出しない", () => {
  vi.stubEnv("OCR_PROVIDER", "gemini");
  expect(getOcrProviders).toThrow("GEMINI_API_KEY");
  vi.stubEnv("GEMINI_API_KEY", "   ");
  expect(getOcrProviders).toThrow("GEMINI_API_KEY");
  vi.stubEnv("GEMINI_API_KEY", "fake-test-key");
  const providers = getOcrProviders();
  expect(providers).toMatchObject([{ name: "gemini", model: DEFAULT_GEMINI_MODEL }]);
  expect(JSON.stringify(providers)).not.toContain("fake-test-key");
});

it("正規化した主モデルが既定と異なる場合だけ既定モデルを予備にする", () => {
  vi.stubEnv("OCR_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "fake-test-key");
  vi.stubEnv("GEMINI_MODEL", "Gemini Test");
  expect(getOcrProviders()).toMatchObject([{ model: "gemini-test" }, { model: DEFAULT_GEMINI_MODEL }]);
  vi.stubEnv("GEMINI_MODEL", "models/" + DEFAULT_GEMINI_MODEL.toUpperCase());
  expect(getOcrProviders()).toMatchObject([{ model: DEFAULT_GEMINI_MODEL }]);
});

it("既定のメモリ実装を共有し、設定変更時に未実装の接続先を拒否する", () => {
  expect(getRepository().name).toBe("memory");
  expect(getCalendarExporter().name).toBe("mock");
  expect(getAuth().name).toBe("mock");
  expect(getRepository()).toBe(getRepository());
  expect(getCalendarExporter()).toBe(getCalendarExporter());
  expect(getAuth()).toBe(getAuth());
  expect(getUsageCounter()).toBe(getUsageCounter());
  vi.stubEnv("DATA_BACKEND", "supabase");
  vi.stubEnv("CALENDAR_BACKEND", "google");
  vi.stubEnv("AUTH_BACKEND", "better-auth");
  expect(getRepository).toThrow("未実装");
  expect(getCalendarExporter).toThrow("未実装");
  expect(getAuth().name).toBe("better-auth");
  expect(getAuth()).toBe(getAuth());
});

it("本番では既定・明示・不明値のmock認証を拒否する", () => {
  vi.stubEnv("NODE_ENV", "production");
  for (const value of [undefined, "mock", "unknown"]) {
    vi.stubEnv("AUTH_BACKEND", value);
    expect(getAuth).toThrow("mock認証");
  }
});

it("OCRの停止スイッチと日次上限を毎回読み直す", () => {
  expect(getOcrLimits()).toEqual({ enabled: true, perUser: 20, global: 50 });
  vi.stubEnv("OCR_ENABLED", "TRUE");
  vi.stubEnv("OCR_DAILY_LIMIT_PER_USER", "2x");
  vi.stubEnv("OCR_DAILY_LIMIT_GLOBAL", "");
  expect(getOcrLimits()).toEqual({ enabled: false, perUser: 20, global: 50 });
  vi.stubEnv("OCR_ENABLED", "true");
  vi.stubEnv("OCR_DAILY_LIMIT_PER_USER", "0");
  vi.stubEnv("OCR_DAILY_LIMIT_GLOBAL", "12");
  expect(getOcrLimits()).toEqual({ enabled: true, perUser: 0, global: 12 });
});
