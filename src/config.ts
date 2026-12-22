import { BetterAuthAuth } from "@/adapters/auth/better-auth";
import { MockAuth } from "@/adapters/auth/mock";
import { MockCalendarExporter } from "@/adapters/calendar/mock";
import { DEFAULT_GEMINI_MODEL, GeminiOcrProvider, normalizeModelId } from "@/adapters/ocr/gemini";
import { MockOcrProvider } from "@/adapters/ocr/mock";
import { parseOcrResponse } from "@/domain/schema";
import type { OcrResponse } from "@/domain/types";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRepository } from "@/adapters/repo/memory";
import { NeonRepository } from "@/adapters/repo/neon";
import { MemoryShareStore } from "@/adapters/share/memory";
import { NeonShareStore } from "@/adapters/share/neon";
import type { ShareStore } from "@/ports/share";
import { NeonUsageCounter } from "@/adapters/usage/neon";
import { MemoryUsageCounter } from "@/adapters/usage/memory";
import type { Auth } from "@/ports/auth";
import type { CalendarExporter } from "@/ports/calendar";
import type { OcrProvider } from "@/ports/ocr";
import type { Repository } from "@/ports/repository";
import type { UsageCounter } from "@/ports/usage";

const memory = globalThis as typeof globalThis & {
  shiftRepository?: Repository;
  shiftCalendar?: CalendarExporter;
  shiftAuth?: Auth;
  shiftBetterAuthAuth?: Auth;
  shiftUsage?: UsageCounter;
  shiftShareStore?: ShareStore;
};

/**
 * モックの読み取りが返す見本を MOCK_OCR_SAMPLE（プロジェクト内の data/ 以下のJSON）から読む。
 * 本物の見本は git に入れないため。未設定・読めないときはテスト用の架空データ。
 */
export function loadMockOcrSample(path = process.env.MOCK_OCR_SAMPLE): OcrResponse | undefined {
  if (!path?.trim()) return undefined;
  // data/ の外は読まない。読む場所を data/ の下に固定する（ビルドがプロジェクト全体を取り込まないため）。
  const parts = path.trim().split(/[\\/]+/);
  if (parts[0] !== "data" || parts.length < 2 || parts.some(p => p === ".." || p === "")) return undefined;
  try {
    const parsed = parseOcrResponse(JSON.parse(readFileSync(join(process.cwd(), "data", ...parts.slice(1)), "utf8")));
    return parsed.ok ? parsed.value : undefined;
  } catch {
    return undefined;
  }
}

export function getOcrProviders(): OcrProvider[] {
  if (process.env.OCR_PROVIDER !== "gemini") return [new MockOcrProvider({ response: loadMockOcrSample() })];
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY が未設定です");
  const model = normalizeModelId(process.env.GEMINI_MODEL);
  const primary = new GeminiOcrProvider({ apiKey, model });
  if (model === DEFAULT_GEMINI_MODEL) return [primary];
  return [primary, new GeminiOcrProvider({ apiKey, model: DEFAULT_GEMINI_MODEL })];
}

export function getRepository(): Repository {
  if (process.env.DATA_BACKEND === "supabase") throw new Error("未実装");
  return memory.shiftRepository ??= new MemoryRepository();
}

/**
 * 利用者ごとの保存先。neon と better-auth は必ず組で使う。
 * - neon だけ: mock の固定ユーザーは auth_user に無く、外部キーで壊れる。
 * - better-auth だけ: メモリの保存先は全員で1つなので、他人のデータが見えてしまう。
 * どちらも、保存の API を 500 で止める（端末保存の画面には影響しない）。
 */
export function getRepositoryFor(userId: string): Repository {
  const neon = process.env.DATA_BACKEND === "neon";
  const betterAuth = process.env.AUTH_BACKEND === "better-auth";
  if (neon && !betterAuth) throw new Error("DATA_BACKEND=neon には AUTH_BACKEND=better-auth が必要です");
  if (betterAuth && !neon) throw new Error("AUTH_BACKEND=better-auth には DATA_BACKEND=neon が必要です");
  return neon ? new NeonRepository(userId) : getRepository();
}

export function getCalendarExporter(): CalendarExporter {
  if (process.env.CALENDAR_BACKEND === "google") throw new Error("未実装");
  return memory.shiftCalendar ??= new MockCalendarExporter();
}

export function getAuth(): Auth {
  if (process.env.AUTH_BACKEND === "better-auth") return memory.shiftBetterAuthAuth ??= new BetterAuthAuth();
  if (process.env.NODE_ENV === "production") throw new Error("本番環境ではmock認証を使用できません");
  return memory.shiftAuth ??= new MockAuth();
}

export function getShareStore(): ShareStore {
  if (process.env.DATA_BACKEND === "neon") return new NeonShareStore();
  return memory.shiftShareStore ??= new MemoryShareStore(getRepository());
}

export function getUsageCounter(): UsageCounter {
  if (process.env.DATA_BACKEND === "neon") return new NeonUsageCounter();
  return memory.shiftUsage ??= new MemoryUsageCounter();
}

function dailyLimit(raw: string | undefined, defaultValue: number) {
  const value = Number(raw);
  return raw?.trim() && Number.isSafeInteger(value) && value >= 0 ? value : defaultValue;
}

export function getOcrLimits() {
  return {
    enabled: (process.env.OCR_ENABLED ?? "true") === "true",
    perUser: dailyLimit(process.env.OCR_DAILY_LIMIT_PER_USER, 20),
    global: dailyLimit(process.env.OCR_DAILY_LIMIT_GLOBAL, 50),
  };
}
