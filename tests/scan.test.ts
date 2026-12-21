import { describe, expect, it } from "vitest";
import { defaultRects, defaultYearMonth, fromRelative, LAST_CROP_KEY, ocrErrorMessage,
  parseLastCrop, toRelative } from "../src/lib/scan";

describe("読み取り範囲", () => {
  it("初期枠は画像内の日付と行の位置にある", () => {
    expect(defaultRects(1000, 1000)).toEqual({
      header: { x: 50, y: 150, w: 900, h: 50 },
      row: { x: 50, y: 400, w: 900, h: 60 },
    });
    for (const r of Object.values(defaultRects(384, 512))) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(384);
      expect(r.y + r.h).toBeLessThanOrEqual(512);
    }
  });

  it("相対座標で往復でき、別の縦横比にも合わせられる", () => {
    const size = { width: 800, height: 400 };
    const rect = { x: 100, y: 100, w: 700, h: 80 };
    const relative = toRelative(rect, size);
    expect(fromRelative(relative, size)).toEqual(rect);
    expect(fromRelative(relative, { width: 400, height: 800 }))
      .toEqual({ x: 50, y: 200, w: 350, h: 160 });
  });

  it("保存された2枠を復元し、破損した値を無視する", () => {
    expect(LAST_CROP_KEY).toBe("shiftocr:lastCrop");
    const crop = defaultRects(1, 1);
    expect(parseLastCrop(JSON.stringify(crop))).toEqual(crop);
    for (const input of [null, "", "{", "null", "[]", "{}", '{"header":{}}']) {
      expect(parseLastCrop(input)).toBeNull();
    }
    for (const bad of [{ w: 0 }, { h: -1 }, { x: -.1 }, { y: .99 }, { w: 1 }, { x: "0" }]) {
      const row = { ...crop.row, ...bad };
      expect(parseLastCrop(JSON.stringify({ ...crop, row }))).toBeNull();
      expect(parseLastCrop(JSON.stringify({ ...crop, header: row }))).toBeNull();
    }
  });
});

it.each([
  [401, "ログイン"], [413, "自動で縮小して再送"], [415, "JPEGのみ"],
  [429, "今日の読み取り回数の上限"], [502, "明るい場所で真上から、表全体"],
  [503, "一時停止中"], ["network", "下書きは端末に残"], [400, "予期しないエラー"],
] as const)("エラー %s の案内", (status, message) => {
  expect(ocrErrorMessage(status)).toContain(message);
});

it("月末でも翌月を選び、12月は翌年の1月に進む", () => {
  expect(defaultYearMonth(new Date(2026, 0, 31))).toBe("2026-02");
  expect(defaultYearMonth(new Date(2026, 11, 31))).toBe("2027-01");
});
