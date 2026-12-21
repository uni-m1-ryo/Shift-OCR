import { expect, test } from "@playwright/test";

// 設定画面: 確認画面の「凡例に追加」リンクと同じ URL から、新しい記号（夜勤）を追加し、履歴で元に戻す。
test("凡例に記号を追加し、履歴で元に戻す", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/settings?add=" + encodeURIComponent("N"));
  await expect(page.getByRole("heading", { name: "記号を追加" })).toBeVisible({ timeout: 15_000 });
  const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "記号を追加" }) });
  await expect(form.getByLabel("記号", { exact: true })).toHaveValue("N");

  await form.getByLabel("開始", { exact: true }).fill("22:00");
  await form.getByLabel("終了", { exact: true }).fill("07:00");
  await form.getByRole("button", { name: "保存" }).click();
  // 終了が開始より前なのに「翌日終了」が無い → 保存できない
  await expect(page.getByRole("alert").filter({ hasText: "翌日" })).toBeVisible();

  await form.getByLabel("翌日終了").check();
  await form.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("heading", { name: "記号を追加" })).toBeHidden();
  await expect(page.getByText("22:00", { exact: false }).first()).toBeVisible();

  // 履歴（追加前の凡例）に戻すと N が消える
  const restore = page.getByRole("button", { name: "この凡例に戻す" });
  await expect(restore).toHaveCount(1);
  await restore.click();
  await expect(page.getByText("22:00", { exact: false })).toHaveCount(0);
});

test("ホーム: 初回は下書きなし、読み取りへの入口がある", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "シフトOCR" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/下書きはありません/)).toBeVisible();
  await expect(page.getByRole("link", { name: "新しく読み取る" })).toHaveAttribute("href", "/scan");
});
