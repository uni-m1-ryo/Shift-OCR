import { expect, test } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 通しテスト: 画像を選ぶ → 傾き補正 → 自分の名前をタップ → 送る画像を確認 → 読み取る → 確認 → 登録。
// テスト画像は data/（git管理外）にある。無ければ飛ばす。
const PHOTO = fileURLToPath(new URL("../data/input/258e7a13-d3de-416e-8956-42138df5ee76.jpg", import.meta.url));
// 傾き補正後の画像（約1125×1489）での、行6の名前の位置
const TAP = { x: 165 / 1125, y: 615 / 1489 };

test.skip(!existsSync(PHOTO), "テスト画像がありません（data/input）");

test("読み取り → 確認・確定 → 登録 → ICS", async ({ page }) => {
  await page.goto("/scan");
  await page.getByLabel("写真・ファイルを選ぶ").setInputFiles(PHOTO);

  // 解像度が低めの警告が出たら続ける（1108×1477 は "low"）
  const proceed = page.getByRole("button", { name: "このまま続ける" });
  await proceed.click({ timeout: 15_000 }).catch(() => undefined);

  const table = page.getByRole("img", { name: "傾きを補正したシフト表" });
  await expect(table).toBeVisible({ timeout: 15_000 });
  // 傾き補正後の画像（ブラウザで作ったもの）を保存（検出の不具合を Node で再現するため）
  const tableUrl = await table.locator("canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/png"));
  writeFileSync(`.playwright/table-${test.info().project.name}.png`, Buffer.from(tableUrl.split(",")[1]!, "base64"));
  const box = (await table.boundingBox())!;
  await table.click({ position: { x: box.width * TAP.x, y: box.height * TAP.y } });

  // 自動の枠が出て、送る画像を確認できる
  await page.getByRole("button", { name: "送る画像を確認" }).click();
  await expect(page.getByText("この画像だけが送られます")).toBeVisible();
  // 送る画像（プレビューのキャンバス）を保存して、あとで目で確かめられるようにする
  const dataUrl = await page.getByRole("img", { name: "送る画像のプレビュー" }).locator("canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.92));
  writeFileSync(`.playwright/sent-${test.info().project.name}.jpg`, Buffer.from(dataUrl.split(",")[1]!, "base64"));
  const ocr = page.waitForResponse((r) => r.url().endsWith("/api/ocr"), { timeout: 120_000 });
  await page.getByRole("button", { name: "読み取る" }).click();
  const body = await (await ocr).json();
  const m0 = body.months?.[0];
  test.info().annotations.push({ type: "ocr", description: `${m0?.year_month} evidence=${m0?.year_month_evidence} weekdays=${m0?.days?.filter((d: { weekday_seen: string | null }) => d.weekday_seen).length}/${m0?.days?.length}` });
  console.log("[ocr]", test.info().annotations.at(-1)?.description);
  // 送った画像に見出し（日付・曜日）が入っていれば、曜日が読める。入っていない＝別の行を送っている
  const weekdays = m0?.days?.filter((d: { weekday_seen: string | null }) => d.weekday_seen).length ?? 0;
  expect(weekdays, "見出しの曜日が読めていない（見出しではない行を送った可能性）").toBeGreaterThanOrEqual(28);

  // 確認画面へ
  await page.waitForURL(/\/review\//, { timeout: 120_000 });
  await expect(page.getByRole("heading", { name: "シフトの確認・修正" })).toBeVisible();
  // 切り出しに表題（年月）が無いと、年月の確認を求められる（本物の読み取りのとき）
  const ym = page.getByRole("button", { name: "この年月で正しい" });
  if (await ym.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await expect(page.getByLabel("対象年月")).toHaveValue("2026-12");
    await ym.click();
  }
  const confirm = page.getByRole("button", { name: "この月の内容で正しい" });
  await expect(confirm).toBeEnabled({ timeout: 15_000 });
  await confirm.click();
  await expect(page.getByText("確定済み")).toBeVisible();
  await page.getByRole("link", { name: "登録へ進む" }).click();

  // 登録画面（モックのカレンダー）
  await page.waitForURL(/\/export\//);
  await expect(page.getByText("登録内容（22件）")).toBeVisible({ timeout: 15_000 });
  const add = page.getByRole("button", { name: "Googleカレンダーに追加" });
  await expect(add).toBeDisabled(); // 登録先を確認するまで押せない
  await page.getByLabel("このアカウントに登録する").check();
  await add.click();
  await expect(page.getByText("すべての予定を登録しました。")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("成功 22件　失敗 0件　不明 0件　待機 0件")).toBeVisible();

  // ICS（予定22件、CRLF）
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "ICSをダウンロード（iPhone・TimeTree用）" }).click(),
  ]);
  const ics = readFileSync((await download.path())!, "utf8");
  expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(22);
  expect(ics).toContain("\r\n");
  expect(download.suggestedFilename()).toMatch(/^shift-2026-12.*\.ics$/);

  // モックのカレンダーに22件。もう一度登録しても増えない（再開・重複防止）
  await page.getByRole("link", { name: "モックのカレンダーを見る" }).click();
  await expect(page.getByText("全22件")).toBeVisible({ timeout: 15_000 });

  // ホームに「登録済み」として出る
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "登録済み" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("登録の記録はありません。")).toHaveCount(0);
});
