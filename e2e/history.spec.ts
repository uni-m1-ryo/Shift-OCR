import { expect, test } from "@playwright/test";

// ホームの「登録済み」は最新の月だけ。それより前は「過去の記録を確認する」から見る。
const record = (year_month: string, confirmed_at: string) =>
  ({ id: year_month, year_month, confirmed_at, status: "confirmed", days: [] });

test("過去の記録: 最新の月はホーム、それ以前は別の画面", async ({ page }) => {
  await page.addInitScript((list) => localStorage.setItem("shiftocr:schedules", JSON.stringify(list)), [
    record("2026-10", "2026-12-20T00:00:00.000Z"), // あとから登録した古い月
    record("2026-12", "2026-12-18T00:00:00.000Z"),
    record("2026-11", "2026-11-18T00:00:00.000Z"),
  ]);
  await page.goto("/");
  await expect(page.getByText("2026-12", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("2026-11", { exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "過去の記録を確認する" }).click();
  await expect(page.getByRole("heading", { name: "過去の記録" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("strong")).toHaveText(["2026-11", "2026-10"]);

  await page.getByRole("link", { name: "ホームに戻る" }).click();
  await expect(page.getByRole("link", { name: "新しく読み取る" })).toBeVisible();
});

test("過去の記録: 1か月分だけならボタンを出さない", async ({ page }) => {
  await page.addInitScript((list) => localStorage.setItem("shiftocr:schedules", JSON.stringify(list)),
    [record("2026-12", "2026-12-18T00:00:00.000Z")]);
  await page.goto("/");
  await expect(page.getByText("2026-12", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "過去の記録を確認する" })).toHaveCount(0);
});
