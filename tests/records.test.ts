import { expect, it } from "vitest";
import { splitRecords } from "@/lib/records";
import type { ScheduleRecord } from "@/ports/repository";

const record = (id: string, year_month: string, confirmed_at: string | null, status: ScheduleRecord["status"] = "confirmed"): ScheduleRecord =>
  ({ id, year_month, confirmed_at, status, days: [] });

it("最新の月を1件だけ分け、残りを新しい月から並べる（確定した順ではない）", () => {
  const list = [
    record("oct", "2026-10", "2026-12-20T00:00:00Z"),
    record("jan", "2027-01", "2026-12-18T00:00:00Z"),
    record("dec", "2026-12", "2026-11-18T00:00:00Z"),
  ];
  const { latest, older } = splitRecords(list);
  expect(latest?.id).toBe("jan");
  expect(older.map(s => s.id)).toEqual(["dec", "oct"]);
  expect(list.map(s => s.id)).toEqual(["oct", "jan", "dec"]);
});

it("同じ月が複数あるときは、あとに確定したものを最新にする", () => {
  const { latest, older } = splitRecords([
    record("old", "2026-12", "2026-12-01T00:00:00Z"), record("new", "2026-12", "2026-12-02T00:00:00Z"),
  ]);
  expect([latest?.id, ...older.map(s => s.id)]).toEqual(["new", "old"]);
});

it("未確定は除き、記録が無ければ空", () => {
  expect(splitRecords([record("draft", "2026-12", null, "draft")])).toEqual({ latest: undefined, older: [] });
});
