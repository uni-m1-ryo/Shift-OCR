import { afterEach, expect, it, vi } from "vitest";
import { LocalRepository } from "@/adapters/repo/local";
import { loadMockOcrSample } from "@/config";
import { DEFAULT_LEGEND } from "@/domain/defaultLegend";
import { parseInitialLegend } from "@/lib/server/initial-legend";
import type { Legend } from "@/domain/types";

afterEach(() => vi.unstubAllEnvs());

const custom: Legend = { X: { label: "X", kind: "work", start: "09:00", end: "18:00", ends_next_day: false } };

it("INITIAL_LEGEND_JSON があればそれを使う", () => {
  expect(parseInitialLegend(JSON.stringify(custom))).toEqual({ legend: custom, source: "env" });
});

it.each([
  ["未設定", undefined],
  ["空", "  "],
  ["壊れたJSON", "{"],
  ["空の凡例", "{}"],
  ["時刻の形が違う", JSON.stringify({ X: { ...custom.X, start: "9:00" } })],
  ["キーと label が違う", JSON.stringify({ Y: custom.X })],
])("%s なら架空の初期値に戻す", (_name, raw) => {
  const { legend, source } = parseInitialLegend(raw);
  expect(source).toBe("default");
  expect(legend).toEqual(DEFAULT_LEGEND);
  expect(legend).not.toBe(DEFAULT_LEGEND);
});

it("モックの見本は data/ 以下だけ読む", () => {
  expect(loadMockOcrSample(undefined)).toBeUndefined();
  expect(loadMockOcrSample("tests/fixtures/sample-2026-12.json")).toBeUndefined();
  expect(loadMockOcrSample("data/../tests/fixtures/sample-2026-12.json")).toBeUndefined();
  expect(loadMockOcrSample("data/")).toBeUndefined();
  expect(loadMockOcrSample("/etc/passwd")).toBeUndefined();
  expect(loadMockOcrSample("data/does-not-exist.json")).toBeUndefined();
});

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

it("凡例の初期値は初回だけ入り、履歴に残さない", async () => {
  const repo = new LocalRepository(memoryStorage());
  expect(repo.hasStoredLegend()).toBe(false);
  await repo.seedLegend(custom);
  expect(repo.hasStoredLegend()).toBe(true);
  expect(await repo.getLegend()).toEqual(custom);
  expect(await repo.listLegendHistory()).toEqual([]);
  await repo.seedLegend(DEFAULT_LEGEND);
  expect(await repo.getLegend()).toEqual(custom);
});
