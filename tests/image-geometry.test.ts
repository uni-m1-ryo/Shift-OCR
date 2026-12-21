import { expect, test } from "vitest";
import {
  checkResolution, chooseScale, clampRect, isRectUsable, normalizeRect, planStack, rotatedSize,
} from "../src/lib/image/geometry";

test("逆向きの枠を正規化し、画像外でも1pxを残す", () => {
  const bounds = { width: 100, height: 80 };
  const r = { x: 20, y: 90, w: -30, h: -20 };
  expect(normalizeRect(r)).toEqual({ x: -10, y: 70, w: 30, h: 20 });
  expect(clampRect(r, bounds)).toEqual({ x: 0, y: 70, w: 20, h: 10 });
  expect(clampRect({ x: 110, y: -5, w: 3, h: 2 }, bounds))
    .toEqual({ x: 99, y: 0, w: 1, h: 1 });
});

test("最小幅と高さを両方満たす", () => {
  const r = { x: 0, y: 0, w: 16, h: 8 };
  expect(isRectUsable(r)).toBe(true);
  expect(isRectUsable({ ...r, w: 15 })).toBe(false);
  expect(isRectUsable({ ...r, h: 7 })).toBe(false);
  expect(isRectUsable(r, { w: 20, h: 8 })).toBe(false);
});

test("縮小・等倍・拡大と上限", () => {
  expect(chooseScale(3000)).toBe(0.8);
  expect(chooseScale(2400)).toBe(1);
  expect(chooseScale(1600)).toBe(1);
  expect(chooseScale(1000)).toBe(1.6);
  expect(chooseScale(500)).toBe(2);
  expect(chooseScale(500, { maxUpscale: 1.5 })).toBe(1.5);
});

test("共通の横範囲で見出しと行を整数座標に隙間なく積む", () => {
  expect(planStack(
    { x: 30, y: 5, w: 80, h: 11 },
    { x: 10, y: 200, w: 70, h: 15 },
    { minWidth: 150 },
  )).toEqual({
    width: 150, height: 40, scale: 1.5, source: { x: 10, w: 100 },
    header: { sy: 5, sh: 11, dy: 0, dh: 17 },
    row: { sy: 200, sh: 15, dy: 17, dh: 23 },
  });
});

test("直角で余分な1pxを作らず、小角度では切り上げる", () => {
  expect(rotatedSize(100, 50, 0)).toEqual({ width: 100, height: 50 });
  expect(rotatedSize(100, 50, 90)).toEqual({ width: 50, height: 100 });
  expect(rotatedSize(100, 50, -1)).toEqual({ width: 101, height: 52 });
});

test("長辺で解像度を判定する", () => {
  expect(checkResolution(384, 512)).toEqual({
    level: "too_low", message: "解像度が足りません。表に近づいて撮り直してください",
  });
  expect(checkResolution(1108, 1477)).toEqual({
    level: "low", message: "解像度が低めです。読み取りに失敗しやすくなります",
  });
  expect(checkResolution(999, 500).level).toBe("too_low");
  expect(checkResolution(1000, 500).level).toBe("low");
  expect(checkResolution(1599, 500).level).toBe("low");
  expect(checkResolution(1600, 500)).toEqual({ level: "ok", message: "" });
});
