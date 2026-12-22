# 導入したアプリ・ツールの記録

このプロジェクトのために、ダウンロード・インストールしたものの一覧。追加・削除したらここを更新する。
（2026-12-17 作成）

## 1. プロジェクト内（`node_modules/`、git管理外。約0.5GB）

`npm install` で `package.json` から入る。消すときは `node_modules` フォルダを削除するだけでよい（`npm install` で戻せる）。

### アプリ本体が使うもの（dependencies）
| パッケージ | 版 | 用途 |
|---|---|---|
| next | 16.5.3 | 画面とサーバー関数（Next.js） |
| react / react-dom | 19.3 | 画面の部品 |
| @google/genai | 3.11 | Gemini API の呼び出し（読み取り） |
| zod | 4.6 | AI出力・入力値の検証 |
| better-auth | 1.7.31 | ログイン（Googleログイン、セッション、許可リスト）。2026-12-21 導入。依存（kysely、jose など）込みで node_modules が約12MB増えた。テレメトリは設定で無効 |
| （一時）auth（Better Auth の CLI） | 1.7.31 | `npx auth@1.7.31 generate` で表の SQL を作るときだけ使う。npm のキャッシュ（`%LOCALAPPDATA%\npm-cache\_npx`、他の npx 実行分を含めて約54MB）に残る。消すときは `npm cache clean --force` か、そのフォルダを削除 |
| @neondatabase/serverless | 1.2.2 | Neon（PostgreSQL）への接続ドライバー。2026-12-21 導入、約0.5MB |
| @vercel/functions | 4.0.7 | `attachDatabasePool` で、Vercel の関数が一時停止する前に、使っていない DB 接続を閉じる（`src/lib/server/db.ts`）。2026-12-22 導入。依存（@vercel/oidc、execa など約20個）込みで約1.8MB。※ 導入前の見積もり（約0.37MB）より大きかった。@vercel/oidc の先の依存を数えていなかったため |
| ics | 3.13 | ICS生成用に導入。**現在は未使用**（UTF-8の折り返しを制御するため自前実装にした。`src/domain/ics.ts`）。不要なら削除してよい |

### 開発・テストだけで使うもの（devDependencies。公開されるアプリには入らない）
| パッケージ | 版 | 用途 |
|---|---|---|
| typescript | 7.0 | 型チェック |
| vitest | 5.1 | 単体テスト |
| tailwindcss / @tailwindcss/postcss / postcss | 4.3 / 8.5 | 画面のスタイル |
| sharp | 0.35 | テスト画像の切り出し・傾き補正（`scripts/`）。ブラウザ側では使わない |
| tsx | 4.23 | TypeScript のスクリプトを直接実行（`scripts/`） |
| @types/node, @types/react, @types/react-dom | — | 型定義 |
| @playwright/test | 1.66 | ブラウザを自動操作する通しテスト（下の2.と組で使う） |

## 2. プロジェクトの外（PC全体の共有フォルダ）

| もの | 場所 | 大きさ | 用途 | 消し方 |
|---|---|---|---|---|
| Playwright のブラウザ一式（chromium-1259、chromium_headless_shell-1259、ffmpeg-1013、winldd-1007） | `C:\Users\Noah4\AppData\Local\ms-playwright` | 約979MB | 通しテストでアプリを実際のブラウザで動かす | `npx playwright uninstall --all`、またはフォルダごと削除 |

### Playwright のブラウザを消すとき

プロジェクトのフォルダで、次のコマンドを実行する。上の4つ（約979MB）がすべて消える。

```
npx playwright uninstall --all
```

- 消した後に通しテスト（`npm run e2e`）を動かすには、`npx playwright install chromium` で入れ直す。
- `node_modules` を先に消すと、このコマンドは使えない。そのときは `C:\Users\Noah4\AppData\Local\ms-playwright` フォルダをそのまま削除する。

※ 導入前の見積もり（約150MB）より大きかった。Chromium 本体のほかに、画面なしで動く版・動画記録用の ffmpeg・補助ツールが一緒に入るため。

## 3. 以前から入っていたもの（このプロジェクトで新しく入れたものではない）

| もの | 版 | 用途 |
|---|---|---|
| Node.js / npm | 26.15 / 11.21 | 実行環境 |
| Codex CLI ＋ Claude Code の Codex プラグイン | 0.177.4 | 実装の委譲（CLAUDE.md の役割分担） |
| Git | — | 版管理 |

Python は入っていない（画像処理は Node の sharp で行っている）。
