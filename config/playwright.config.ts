import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

// 通しテスト（画面を実際のブラウザで操作する）。実行: npm run e2e
// 既定は読み取りをモック（.env.local の MOCK_OCR_SAMPLE、無ければ tests/fixtures の架空データを返す）。E2E_REAL_OCR=1 で .env.local の Gemini を使う。
const root = fileURLToPath(new URL("..", import.meta.url));
const port = 3123;
const realOcr = process.env.E2E_REAL_OCR === "1";

export default defineConfig({
  testDir: "../e2e",
  timeout: realOcr ? 180_000 : 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "../.playwright/results",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "pc", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } }, // 幅412px。Chromium で動くスマホ相当
  ],
  webServer: {
    command: `npx next dev -p ${port}`,
    cwd: root,
    port,
    reuseExistingServer: false,
    timeout: 120_000,
    // Next.js は既にある環境変数を .env.local で上書きしないので、ここで読み取りの方式を固定できる
    // ログイン・保存先・カレンダーも .env.local に左右されないよう、モックと端末保存に固定する
    env: {
      BETTER_AUTH_URL: `http://localhost:${port}`,
      AUTH_BACKEND: "mock", DATA_BACKEND: "memory", NEXT_PUBLIC_DATA_BACKEND: "local",
      CALENDAR_BACKEND: "mock", NEXT_PUBLIC_CALENDAR_BACKEND: "mock",
      ...(realOcr ? {} : { OCR_PROVIDER: "mock" }),
    },
  },
});
