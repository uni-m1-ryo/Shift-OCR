# 設計書（M1：許可した人が使える）

要件は [docs/requirements.md](requirements.md)（v1.0）。この文書は「どう作るか」と「作業の分け方」。
決定（2026-12-17）: 共有期限は7日、共有ページはログイン不要、罫線検出（1タップ選択）に挑戦する、Gemini APIキーは `.env.local` に設定済み。
変更（2026-12-21）: DBは Neon、ログインは Better Auth（DBセッション）、権限はサーバー側で確認。DBと関数はシンガポール。主な利用者は日本在住。詳細は「DB・ログイン・公開（T10）」。

## 方針：アカウントが要る部分はモックで作り、後で差し替える

外部サービス（Gemini・Neon・Google）は、すべて `src/ports/` のインターフェース越しに使う。
実装は `src/adapters/` に置き、`src/config.ts` が環境変数で選ぶ。ドメインのロジック（`src/domain/`）は外部を一切知らない。

| 差し替え口 | インターフェース | mock（先に作る） | 本物（後） | 選ぶ環境変数 |
|---|---|---|---|---|
| 読み取り | `OcrProvider` | `tests/fixtures/sample-2026-12.json` を返す | Gemini（`@google/genai`） | `OCR_PROVIDER=mock\|gemini` |
| 保存 | `Repository` | メモリ／localStorage | Neon（サーバー経由） | `DATA_BACKEND=memory\|neon` |
| カレンダー | `CalendarExporter` | メモリ（登録した予定を一覧できる） | Google Calendar API | `CALENDAR_BACKEND=mock\|google` |
| ログイン | `Auth` | 固定ユーザー | Better Auth（Google、DBセッション）＋許可リスト | `AUTH_BACKEND=mock\|better-auth` |

- `.env.local` の値（特にAPIキー）は、AIに渡さず、ログ・画面にも出さない。依頼文でも「`.env*` を読むな」と明記する。
- Geminiだけは本物を試せる状態（キー設定済み）。ただし実際の写真を送るのは「範囲を切り出した画像」だけ（同僚の名前を含めない）。

## ディレクトリ

```
src/domain/    型・凡例変換・検証・宿直ペア・予定の組み立て・ICS・予定ID（純粋関数。外部を知らない）
src/ports/     差し替え口のインターフェース
src/adapters/  mock と本物の実装
src/app/       Next.js（画面とRoute Handler）
src/config.ts  環境変数でアダプターを選ぶ
tests/         vitest。tests/fixtures に正解データ
config/        ツールの設定（vitest）。Next.js・TypeScript・PostCSS・package.json は規約でルート固定
scripts/       開発用スクリプト（テスト画像の切り出し、Gemini実験）
docs/          要件定義書・設計書・レビュー記録・検証キット（docs/validation）
data/          手元専用（git管理外）: input=元画像, work=切り出し後
```

## データの形

型は `src/domain/types.ts`（確定済み。変更したらここも直す）。流れは次のとおり。

```
OcrResponse（Gemini。生の読み）
  → resolveDays()  凡例で時刻に変換、◎〇祝給を反映      → ResolvedDay[]（flags 付き）
  → validate()     欠落・重複・曜日・異常長・重なり・宿直ペア・集計照合 → flags を足す
  → 確認画面       flags がある日を強調、全部確認 ＋「この月の内容で正しい」 → confirmed
  → buildEvents()  予定（終日の有給、休日給の付記など）にする → CalendarEventInput[]
  → CalendarExporter.upsertEvent / ICS
```

### ルール（要件の確定内容）
- 凡例の初期値: 本物はサーバーの環境変数 `INITIAL_LEGEND_JSON`（git に入れない）。`src/domain/defaultLegend.ts` は架空の凡例で、テスト・モック・予備に使う（下の「凡例の初期値（本物を git に入れない）」）。宿直は `night_duty` の first（1日目）と second（2日目）がペア。AIの `start/end` は参考値で、凡例の変換を正とする（食い違えば `legend_time_mismatch`）。
- `label` はNFKCをかけない（`Ⓝ` と `N` を区別）。
- 下段 `◎`: 上段が勤務でも、その日は `leave`（終日の「有給」予定。`register_full_leave=false` なら登録しない）。
- 下段 `〇`: 半日。開始は凡例どおり、終了は `settings.half_day_end`（13:00）。必ず `half_leave_needs_check`（warn）。
- 下段 `祝給`（既定。`休給` も同じ扱い）: 勤務なら `title_suffix="（休日給）"`。上段が「休」なら矛盾で `off_with_holiday_pay`（warn）。
- 下段 `出`: 表示のみ。
- 上段が勤務で下段に「休」系の記号がある日は `work_with_off_sub`（warn）。
- 宿直: 1日目の翌日は2日目。違えば（月末の1日目を除く）`night_pair_broken`。1日目のない（前日が1日目でない）2日目も同様（月初1日の2日目は前月末の1日目と組むので除く）。`totals_seen.night_duty_count` と1日目の回数が違えば `total_mismatch`。
- 異常な長さ: 14時間超（凡例で定義された勤務は対象外）。開始＝終了は `zero_length`。終了が開始より前なら、凡例で `ends_next_day` なら翌日、そうでなければ `end_before_start`（error）。
- `error` は直すまで登録不可、`warn` は確認したら登録可。

## 画像の切り出し（F2）

1. 端末で向き・傾きを補正（EXIF、罫線から傾きを推定）。**テスト画像の1枚目は約0.65°傾いている**（`scripts/crop-sample.ts` の `deg` 参照）。
2. 手動選択（先に作る）: 日付見出し（日・曜日の2段）と自分の行（上下2段）を2つの枠で指定。
3. 1タップ選択（後で作る・挑戦）: 名前を1回タップ → OpenCV.js で罫線を検出 → 行（上下2段）と見出しを自動で切り出す。失敗したら2へ。
4. 枠の外を塗りつぶし → 縮小 → JPEG（3MB以下、EXIFなし）。見出しと行を縦に並べた1枚にする（`scripts/crop-sample.ts` が見本）。
5. 低解像度の写真は読み取りの前に警告する（`checkResolution`: 長辺1000px未満は「足りない」、1600px未満は「低め」）。実画像で傾き推定は -0.65°（手作業の値と一致、84ms）。テスト画像の2枚目（384×512、2027年1月）はこの検証用。

## 作業の分け方（上から順に。1回の依頼は数ファイル）

各タスクの「完了条件」は `npm test` と `npm run typecheck` が通ること。

| # | 担当 | 内容 | 主なファイル |
|---|---|---|---|
| T0 | Claude | 土台・型・ポート・初期値・正解データ・本書 | 済み |
| T1 | Codex | 凡例変換 `resolveDays`（◎〇祝給・半日・翌日またぎ込み）、予定ID、予定の組み立て `buildEvents` | `src/domain/{resolve,eventId,events}.ts`, tests |
| T2 | Codex | 検証 `validate`（欠落・重複・曜日・異常長・重なり・宿直ペア・集計）、AI出力のzodスキーマ | `src/domain/{validate,nightDuty,schema}.ts`, tests |
| T3 | Codex | ICS生成（UID・DTSTAMP・CRLF・75オクテット折り返し・日本語）、夏時間の扱い | `src/domain/{ics,dst}.ts`, tests |
| T4 | Codex | mockアダプター3種＋`config.ts`、OCR Route Handler（JPEG・3MB検証、1日の回数を先に原子的に加算、緊急停止スイッチ、zod検証、1回だけ再試行） | `src/adapters/**`, `src/config.ts`, `src/app/api/ocr/route.ts` |
| T5 | Claude→Codex | Geminiアダプター（JSONスキーマ固定、プロンプトインジェクション対策）。まず実画像1枚で試す | `src/adapters/ocr/gemini.ts` |
| T6 | Codex | 手動切り出しUI＋端末での傾き補正・塗りつぶし・縮小・JPEG化 | `src/app/scan/**`, `src/lib/image/**` |
| T7 | Codex | 確認・修正画面（強調、時刻入力、「凡例にも反映」、月全体の確認） | `src/app/review/**` |
| T8 | Codex | 登録画面（状態機械 pending/succeeded/failed/unknown、再開、ICS） | `src/app/export/**` |
| T9 | Claude | 1タップ自動切り出し（OpenCV.js）— 難所なので自分で設計し、必要なら調査をAntigravityへ | `src/lib/image/autocrop.ts` |
| T10a | Claude | ログイン: Better Auth（Google、許可リスト、テレメトリ無効）、`requireUser()`、Originの確認、`proxy.ts`、ログイン画面。Better Auth の表の SQL（`npx auth@1.7.31 generate`）と適用スクリプト | `src/lib/server/{auth,allowlist,db,request}.ts`, `src/app/api/auth/**`, `src/app/login/**`, `src/proxy.ts`, `db/migrations/001_auth.sql`, `scripts/db-migrate.ts` |
| T10b | Codex | スキーマのSQL（9表、複合外部キー、CASCADE）、Neonの Repository と回数カウンター | `db/migrations/001_init.sql`, `src/adapters/repo/neon.ts`, `src/adapters/usage/neon.ts` |
| T10c | Codex | 保存・設定・登録記録のAPIと、ブラウザ側の `ServerRepository`。`services.ts` の切り替え。アカウント削除（タイムゾーンの既定 Asia/Tokyo は対応済み） | `src/app/api/{schedules,settings,exports}/**`, `src/adapters/repo/server-client.ts` |
| T10d | Codex | Googleカレンダーの本物（GISのトークン、専用カレンダーの作成、upsert、エラーの分類） | `src/adapters/calendar/google.ts` |
| T10e | Claude | 公開: Vercel（`sin1`）、環境変数、OAuthのURI、プライバシー説明ページ、本番での通し確認（2026-12-22 済み） | `vercel.json`, `src/app/privacy/**` |
| M2a | Codex | 共有の土台: 表の追加（003）、`ShareStore`（Neon と memory）、トークン、共有用の予定と Google の予定追加 URL | `db/migrations/003_share.sql`, `src/ports/share.ts`, `src/adapters/share/{neon,memory}.ts`, `src/lib/server/share-token.ts`, `src/domain/share.ts`, `src/config.ts`, tests |
| M2b | Codex | 共有の API: 発行・一覧・無効化（ログイン必須）と、受け手用の照合（ログイン不要、回数制限）、応答ヘッダー | `src/app/api/shares/**`, `src/app/api/share/route.ts`, `next.config.mjs`, tests |
| M2c | Codex | 共有の画面: 受け手のページ `/share`、ホームでの発行、設定での一覧と無効化 | `src/app/share/page.tsx`, `src/app/page.tsx`, `src/app/settings/page.tsx`, `src/lib/account.ts`, `src/app/site-header.tsx`, `src/lib/share-client.ts` |

## 検証の約束
- 委譲した結果は `git diff` を読み、意図しない変更（特に `.env*`、依存追加、無関係なファイル）がないか確認してから採用する。
- 区切りで `/codex:adversarial-review`。
- 精度テスト用の画像は `data/` に置き、リポジトリに入れない。

## 実験記録

### Geminiで実画像を読む（2026-12-17、`scripts/try-gemini.ts`）
入力: テスト画像1枚目（令和8年12月）から、**名前の列を除いて**「日付・曜日の見出し＋1人2段の行」だけを切り出した1枚（傾き-0.65°補正、約1.8k×0.25k px）。正解は `tests/fixtures/sample-2026-12.json`（人の目で読んだもの）。

| モデルID | 上段 | 下段 | 集計(宿直4/休日9) | 所要 | 備考 |
|---|---|---|---|---|---|
| gemini-3.1-flash-lite | 31/31 | 31/31 | 一致 | 3.7秒 | **既定にする** |
| gemini-3.5-flash | 31/31 | 31/31 | 一致 | 30秒 | 思考トークン2113 |
| gemini-4-hydrogen | 31/31 | 31/31 | 一致 | 59秒 | 思考トークン1255。遅い |
| gemini-2.5-flash | — | — | — | — | 新規利用者には提供終了（404） |

- 結論: 切り出しが良ければ軽量モデルで十分。精度の差は1枚では出なかった（10枚の正解セットで再確認する。未決事項5）。
- `.env.local` の `GEMINI_MODEL` には表示名（`Gemini 4 Hydrogen`）が入っている。APIが受け付けるのはID（`gemini-4-hydrogen`）。`config.ts` は小文字化・空白→ハイフンで正規化して受け付け、既定は `gemini-3.1-flash-lite` とする。
- テスト画像2枚目（2027年1月、384×512）は低解像度。切り出しても文字が読めない見込みなので、「解像度不足」の警告の検証に使う。
- テスト画像1枚目では、本人が指定した行をテストに使う（2026-12-17 決定）。その正解は人の目で確認済みで、`data/fixtures/`（git 管理外）に置く。

### パイプライン通し実験（2026-12-17、`scripts/e2e-sample.ts`）
切り出し画像 → `GeminiOcrProvider`（gemini-3.1-flash-lite）→ `parseOcrResponse` → `resolveDays` → `validateMonth` → `buildEvents`。結果: 2.6秒、31日すべて正解と一致、フラグなし、登録予定22件（勤務19＋終日有給3）。
- `gemini-4-hydrogen` は一度 503（混雑）を返した。OCR Route Handler で「最大2回の試行」を行い、試行ごとに回数制限を消費する。1回目は `GEMINI_MODEL`、2回目は既定の `gemini-3.1-flash-lite`（主モデルが既定と同じなら同じモデルで再試行）。
- **表題を含まない切り出しでは `year_month_evidence` が null になり、モデルは曜日の並びから月を推測する。** T6/T7では、evidence が null のとき、確認画面で年月を必ずユーザーに選ばせる（既定は翌月）。表題の位置を切り出しに含められるなら、そのほうがよい（T9の自動切り出しで検討）。

## 画面の設計（M1の完成まで）

### ルートと流れ
| ルート | 内容 |
|---|---|
| `/` | ホーム: 最近の読み取り（下書き・確定済み）、「新しく読み取る」、設定へのリンク |
| `/scan` | 画像を選ぶ → 向き・傾きの補正 → 範囲の選択（手動2枠／1タップ自動）→ 縮小・JPEG化 → `/api/ocr` → 下書きを保存 → `/review/<id>` |
| `/review/[id]` | 確認・修正（月ごとのタブ、強調、時刻入力、凡例の差分、月全体の確認） |
| `/export/[id]` | 登録（Googleカレンダー／ICS）。確定済みの月だけ |
| `/settings` | 表記名、タイムゾーン、半日の終了時刻、凡例の編集と履歴、データ削除 |
| `/mock-calendar` | （モード=mockのときだけ）モックのカレンダーに入った予定の一覧。登録の動作確認用 |

### サービスの配線（ブラウザ側）
- （2026-12-21 変更）**DBはサーバー経由**。Repository の本物は、ブラウザでは API を呼ぶだけの `ServerRepository`。CalendarExporter は**ブラウザ側**のまま（Googleのトークンをブラウザのメモリにだけ置くため）。
- `src/lib/services.ts` が `NEXT_PUBLIC_DATA_BACKEND`（`local`既定 / `server`）と `NEXT_PUBLIC_CALENDAR_BACKEND`（`mock`既定 / `google`）で選ぶ。
- `LocalRepository`（`src/adapters/repo/local.ts`）: localStorage に保存する Repository。モックのカレンダーも localStorage に永続化（再読み込みしても残る）。
- 下書きは `src/lib/draft-store.ts`（IndexedDB、7日で自動削除、登録完了・ログアウトで削除）。型は `src/domain/draft.ts`。

### 状態の流れ（`src/lib/review.ts` の純粋関数で実装し、画面は薄くする）
```
OcrResponse → buildDraft()  : 各月を resolveDays → validateMonth → DraftMonth
編集操作     → applyEdit()   : 時刻・記号・勤務/休み・行の追加削除 → user_edited、再検証（validateMonth を再実行）、month_confirmed=false
確認         → confirmMonth(): error が残っていれば拒否。warn は reviewed_dates に全部入っていること
凡例の差分   → diffLegend()  : legend_found と保存済み凡例の差（追加・変更）。「更新する」が既定
登録         → runExport()   : 状態機械（pending/succeeded/failed/unknown）、再開、指数バックオフ
```

### 画像処理（`src/lib/image/`、純粋関数はNodeでテストできる形）
- `skew.ts`: グレースケール配列から傾き（度）を推定（射影プロファイル法）。
- `geometry.ts`: 枠の座標の計算（回転後の座標変換、見出し＋行の縦並べ、縮小サイズ）。
- `grid.ts`（T9）: 罫線の検出と「名前をタップ → 行と見出しの枠」の自動提案。OpenCV.js（約8MB）は使わず、まず自前の射影プロファイル法で試す。足りなければ OpenCV.js に切り替える。
- ブラウザ専用（canvas）の部分は薄いラッパーにして、ロジックを持たせない。

### 1タップ選択（T9、2026-12-17、`scripts/grid-sample.ts`）
`src/lib/image/grid.ts`（自前の射影プロファイル法。OpenCV.js は不要だった）。手順: 傾き補正（`skew.ts`、実画像 -0.65°）→ 横罫線の候補 → タップした位置の左右（名前の列）を横切る線だけを残す → 間隔の中央値の6割より近い線を捨てる → タップを挟む2本が自分の行、上へ高さの揃った区画をたどった一番上が見出し。
- 実画像の12人全員について、名前の列（x=120〜200）をタップすると行と見出しを正しく切り出せた（各9〜18ms）。手作業の切り出しより良い（曜日の段が欠けず、集計の列も入る）。
- 試行で分かったこと: (1) 横線の判定を「同じ行の左右の平均」と比べると線そのものが平均に入って検出できない → 上下の画素と比べる。(2) 紙のたわみで1px単位の連続区間は途切れる → 上下1pxの幅を許して割合で数える。(3) 職種名の細かい文字列は罫線と同じくらい連続して見え（0.92）、太さでも区別できない → **間隔の規則性**で捨てる。表の下端の二重線も同じ規則で1本になる。(4) 見出しの下端の線は名前の列で薄い（0.49）→ 横切りの判定は0.45。
- 限界: 名前の列の外（日付のセル）をタップすると、上段・下段を分ける線も横切るため誤る。画面では「自分の名前をタップ」と案内し、提案した枠を表示して確認させる（手で直せる）。見出しが1段だけの表など、見出しと行の高さが大きく違う表は見出しを見つけられない（null → 手動選択）。

## DB・ログイン・公開（T10、2026-12-21 決定）

要件 v1.1 の変更を実装する設計。

- **構成**: Vercel（関数の地域 `sin1`）＋ Neon（`ap-southeast-1`、pooled 接続文字列、`@neondatabase/serverless`）＋ Better Auth 1.7.31（Google）。関数とDBは同じ地域に置く（利用者と関数の往復は1回、関数とDBの往復は数回あるため）。
- **ログイン**（2026-12-21 に Auth.js から Better Auth に変更）: セッションは DB（`auth.session`）に保存し、`session.cookieCache`（5分、`jwe`）で DB を見る回数を減らす。端末ごとのログインを、行を消すだけで取り消せる。
  - 許可リスト（`src/lib/server/allowlist.ts`）: `user.validateUserInfo` で、新規作成・アカウントのひも付け・Google での再ログインのたびに、Google から届いた最新のメールを確かめる（確認済みで、`ALLOWED_EMAILS` に載っていること。小文字で比較）。加えて `databaseHooks.session.create.before` でも確かめ、API ごとに `requireUser()` でもう一度確かめる。
  - Google のトークン: ログインで求める権限は `openid email profile` だけ。`account` 表のトークンは `account.encryptOAuthTokens: true` で暗号化する。カレンダーの権限は今までどおりブラウザで別に取る。
  - テレメトリ: 既定で無効だが（ソースで確認: 環境変数 `BETTER_AUTH_TELEMETRY` か設定のどちらかが真なら有効）、設定で `telemetry.enabled: false` とし、起動時に環境変数も `0` に固定する。
  - IP アドレス: `advanced.ipAddress.disableIpTracking` はあるが、回数制限が弱まるので使わない（セッションに IP が残る点はプライバシー説明に書く）。
  - 表: Better Auth の4表は `auth_user`・`auth_session`・`auth_account`・`auth_verification`（`modelName` で名前を変える。`user` は PostgreSQL の予約語。最初はスキーマ `auth` に分ける案だったが、Neon の pooled 接続では接続ごとの `search_path` 指定が使えない可能性があり、kysely を直接読み込む必要も出るため、名前の頭で分けた）。SQL は `npx auth@1.7.31 generate --config db/auth.config.ts --output db/migrations/001_auth.sql`（本体と同じ版に固定）で作り、レビューしてからコミットする。
  - 適用: `npx tsx scripts/db-migrate.ts --target dev|test|prod`（未適用のファイルだけを1つずつトランザクションで適用し、`schema_migrations` に記録）。本番の接続文字列は `.env.local` に置かず、実行するときだけ `DATABASE_URL_PROD` で渡す。
  - 動作確認: `npx tsx scripts/auth-smoke.ts`（テスト用ブランチで、Neon の Pool での読み書き、許可リスト（作成・再ログイン・外した人のセッション）、テレメトリの固定を確かめる）。2026-12-21、8項目すべて OK。
  - 分かったこと: `validateUserInfo` を設定すると、`internalAdapter.createUser` も作成元（`source`）とリクエストの文脈を要求し、文脈の無いところからはユーザーを作れない（許可リストを迂回できない）。セッション作成前の確認は文脈が無くても動くよう、DB からメールを直接引く。
- **認可**: 状態を読む・変えるすべての API で `requireUser()` を呼ぶ。セッションから user_id を取り出し、許可リストも確かめる。DBに触る関数は第1引数に `userId` を取り、すべてのSQLに `WHERE user_id = $1` を入れる。子テーブルの所有者一致は、複合外部キー `(schedule_id, user_id)` などで保証する。
- **CSRF**: Cookie は `HttpOnly`・`Secure`・`SameSite=Lax`。状態を変える API は、`Origin` が自分のサイトでなければ 403 を返す。Better Auth 自身のエンドポイント（`/api/auth/*`）は Better Auth の Origin の確認に任せる（`advanced.disableCSRFCheck` は使わない）。
- **分担**: 保存・設定・凡例・登録記録・共有・回数はサーバー（`/api/...`）。Googleカレンダーへの書き込みはブラウザで行い（トークンはメモリだけ）、予定ごとの結果（pending/succeeded/failed/unknown）をサーバーへ送って記録する。下書きは今までどおり IndexedDB。
- **環境変数**: ブラウザ側は `NEXT_PUBLIC_DATA_BACKEND=local|server`（local は開発用の localStorage）。サーバー側は `DATA_BACKEND=memory|neon`、`AUTH_BACKEND=mock|better-auth`、`DATABASE_URL`、`AUTH_SECRET`（Better Auth は `BETTER_AUTH_SECRET` が無ければこれを読む）、`BETTER_AUTH_URL`、`AUTH_GOOGLE_ID`、`AUTH_GOOGLE_SECRET`、`ALLOWED_EMAILS`。`ALLOWED_USER_IDS` と Supabase の変数は廃止。
- **回数制限**: `INSERT ... ON CONFLICT (user_id, day) DO UPDATE SET ocr_count = usage_counters.ocr_count + 1 RETURNING ocr_count` で、Gemini を呼ぶ前に原子的に加算する。アプリ全体の回数も同じ方法で、全体用の行で数える。
- **SQL**: ORM は使わず、手書きのSQLを `db/migrations/` に置く（SQLを学ぶ目的のため）。他人のデータを読めないことのテストは、Neonの開発用ブランチ（`DATABASE_URL_TEST`）に対して行う。未設定なら飛ばす。
- **共有（M2）**: `/api/share` がトークンのハッシュで照合し、期限・失効・確定済みを確かめ、日付・時刻・共有用タイトルだけを返す。期限の既定値は未決（要件の未決事項6）。
- **Next.js 16**: `middleware` は `proxy` に変わった（`src/proxy.ts`、Node.js で動く）。`proxy` は Cookie の有無でログイン画面へ振り分けるだけにし、本当の確認は各ページ・各 API で行う（Next.js と Better Auth の資料の推奨）。

### T10b の仕様：アプリの表と Neon の保存処理（2026-12-21）

**表（`db/migrations/002_app.sql`、手書き）**。`user_id` はすべて `text not null references "auth_user"(id) on delete cascade`。時刻は `timestamptz`。
| 表 | 列 | 制約・備考 |
|---|---|---|
| profiles | user_id（主キー）, settings jsonb, updated_at | 1人1行。`Settings` をそのまま入れる |
| workplaces | id uuid（`gen_random_uuid()`）, user_id, name text 既定 '既定の職場', legend jsonb, created_at, updated_at | M1 は1人1つ（`unique (user_id)`）。`unique (id, user_id)` を子の複合外部キー用に持つ |
| legend_history | id bigserial, workplace_id, user_id, legend jsonb, saved_at | `(workplace_id, user_id)` → workplaces の複合外部キー（cascade）。古い順に返す |
| schedules | id text（端末で作った UUID）, user_id, year_month text（`YYYY-MM` の check）, status text（draft/confirmed の check）, confirmed_at, created_at, updated_at | 主キー (id)。`unique (id, user_id)` |
| shifts | schedule_id, user_id, position int, date date, day_status text, start_time text, end_time text, ends_next_day bool, label text, sub_label text, user_edited bool, data jsonb（`ResolvedDay` 全体） | 主キー (schedule_id, position)。`(schedule_id, user_id)` → schedules の複合外部キー（cascade）。`saveSchedule` は同じ schedule の行を消して入れ直す（1トランザクション） |
| calendar_exports | schedule_id, user_id, event_id text, status text（pending/succeeded/failed/unknown の check）, last_error text, updated_at | 主キー (schedule_id, event_id)。`(schedule_id, user_id)` → schedules の複合外部キー（cascade）。**キーは日付ではなく予定ID**（`Repository.getExportStatus` の第2引数は実際には `CalendarEventInput.id`） |
| share_links | id uuid, user_id, schedule_id, token_hash text unique, expires_at, revoked_at, created_at | M2 用に表だけ作る。`(schedule_id, user_id)` → schedules の複合外部キー（cascade） |
| usage_counters | user_id, day date, ocr_count int not null default 0 | 主キー (user_id, day) |
| usage_global | day date（主キー）, ocr_count int not null default 0 | アプリ全体の回数。auth_user を参照しないので別の表 |

**保存処理**
- `src/adapters/repo/neon.ts`: `class NeonRepository implements Repository`。`constructor(userId: string, pool = getPool())`。**すべての SQL に `user_id = $1` を入れる**（他人の行は読めない・書けない）。値は必ずパラメーター（`$n`）で渡し、文字列連結で SQL を作らない。
  - `getSettings`: 行が無ければ `DEFAULT_SETTINGS`。`saveSettings`: upsert。
  - `getLegend`: workplaces の行が無ければ、`getInitialLegend().legend`（`src/lib/server/initial-legend.ts`）で作ってから返す（初回の凡例の初期値。`insert ... on conflict (user_id) do nothing` の後に読み直す）。
  - `saveLegend`: 1トランザクションで、今の凡例を legend_history に入れてから置き換える。`listLegendHistory`: `{ at: saved_at の ISO 文字列, legend }[]`、古い順。
  - `saveSchedule` / `getSchedule` / `listSchedules`: shifts を position 順に `data` から `days` に戻す。`listSchedules` は confirmed_at の新しい順でなくてよい（画面で並べ替えている）。
  - `getExportStatus` / `setExportStatus`: calendar_exports の upsert。schedule がその人のものでなければ書けない（複合外部キーで失敗させ、例外にする）。
- `src/adapters/usage/neon.ts`: `class NeonUsageCounter implements UsageCounter`。1トランザクションで、本人の行を `insert ... on conflict (user_id, day) do update set ocr_count = usage_counters.ocr_count + 1 where usage_counters.ocr_count < $perUser returning ocr_count`。返らなければ rollback して false。続けて usage_global も同じ形で、返らなければ rollback して false。両方返れば commit して true。新規の行は `ocr_count = 1` で入るので、上限が 0 のときは先に false を返す。
- `src/config.ts`: `DATA_BACKEND=neon` のとき、`getRepositoryFor(userId)` が `NeonRepository`、`getUsageCounter()` が `NeonUsageCounter` を返す。memory のときは今までどおり（`getRepositoryFor` は userId を無視して MemoryRepository の共有インスタンス）。既存の `getRepository()` は残す。

**テスト**
- 通常の `npm test` は DB を使わない（`tests/db/` を除外）。DB のテストは `tests/db/*.test.ts` に置き、`npm run test:db`（`config/vitest.db.config.ts`。`.env.local` があれば `process.loadEnvFile` で読み、`DATABASE_URL_TEST` が無ければ全部 skip）で、**テスト用ブランチ**に対して実行する。各テストは自分で作った行（`smoke-` や乱数を付けた user id）だけを作って消す。
- 確かめること: 各メソッドの往復、凡例の初回の初期値と履歴、**他人の schedule・凡例・登録記録が読めない／書けない**（userId を変えた NeonRepository で）、他人の schedule_id に対する setExportStatus は例外、auth_user を消すと全部消える、`tryConsume` を同時に30回呼んで上限20ちょうどだけ true（本人と全体の両方）。
- 結果（2026-12-21）: Codex が実装し、Claude が差分を確認。`npm run test:db` の6件（往復・初回の凡例と履歴・他人の読み書きの拒否・利用者の削除で全部消える・同時30回で本人20回／全体20回ちょうど）がテスト用ブランチで成功。`002_app.sql` を dev・test に適用済み。実装で加えた判断: 他人の schedule ID・予定 ID と重なった更新は、`where ... user_id = $1` と `returning` で検出して例外にする（外部キーだけでは既存行の更新を防げないため）。
- 注意: `usage_counters` は `auth_user` を参照するので、`DATA_BACKEND=neon` は `AUTH_BACKEND=better-auth` と組でしか使えない（T10c で入口を守る）。

### T10c の仕様：保存の API とブラウザ側の切り替え（2026-12-21）

**共通（`src/lib/server/api.ts`）**
- `withUser(req, handler)`: ① GET 以外は `isSameOrigin(req)`（`src/lib/server/request.ts`）でなければ 403 `{ error: "forbidden" }`。② `getAuth().currentUser(req)` が null なら 401 `{ error: "unauthorized" }`。③ `handler(user, getRepositoryFor(user.id))` を呼ぶ。④ 例外は 500 `{ error: "server_error" }`（中身はログにも応答にも出さない）。すべての応答に `Cache-Control: no-store` と `X-Content-Type-Options: nosniff`。
- 本文の上限は 256KB（`content-length` で先に確かめ、超えたら 413）。本文は zod で検証し、通らなければ 400 `{ error: "bad_request" }`。
- `src/config.ts` の `getRepositoryFor`: `DATA_BACKEND=neon` なのに `AUTH_BACKEND` が `better-auth` でなければ例外（固定ユーザーの mock では `auth_user` に行が無く、外部キーで壊れるため）。

**API（すべて `withUser` を通す。`export const runtime = "nodejs"`）**
| ルート | メソッド | 中身 |
|---|---|---|
| `/api/settings` | GET / PUT | `Settings`。PUT は `validateSettings`（`src/lib/settings-form.ts`）も通す |
| `/api/legend` | GET / PUT | `Legend`。zod は `src/lib/server/initial-legend.ts` の凡例のスキーマを export して使い回す（PUT は空の凡例 `{}` も許す） |
| `/api/legend/history` | GET | `{ at, legend }[]` |
| `/api/schedules` | GET | `ScheduleRecord[]` |
| `/api/schedules/[id]` | GET / PUT | GET は無ければ 404。PUT は本文の `id` とパスの `id` が一致すること。`days` は最大 62 件、各 `ResolvedDay` は zod で形を確かめる（`flags` は `{ code, severity, message }` の配列） |
| `/api/schedules/[id]/exports/[eventId]` | GET / PUT | GET は `{ status: ExportStatus \| null }`。PUT は `{ status, lastError? }`（lastError は 500 文字まで）。他人の schedule なら 404 |
| `/api/me` | DELETE | 本人の `auth_user` の行を消す（全部の表が連鎖して消える）。Better Auth のときだけ。mock のときは 404 |
- ID（schedule id・event id）は `^[A-Za-z0-9_-]{1,128}$` に限る。

**ブラウザ側**
- `src/adapters/repo/server-client.ts`: `class ServerRepository implements Repository`（`name = "server"`）。上の API を `fetch`（`cache: "no-store"`、`credentials: "same-origin"`）で呼ぶだけ。応答が ok でなければ例外。`clearAll()` は何もしない（サーバーのデータは消さない。端末の下書きは `DraftStore` が消す）。
- `src/lib/services.ts`: `NEXT_PUBLIC_DATA_BACKEND=server` のとき `getRepository()` は `ServerRepository`。`ensureInitialLegend()` は server のとき何もしない（サーバーの `getLegend` が初回に入れる）。返り値の型は `Repository & { clearAll(): Promise<void> }` のまま。
- 設定画面（`src/app/settings/page.tsx`）の「データの削除」: server のときは、確認のあと `DELETE /api/me` → `clearLocalData()` → `authClient.signOut()` → `/login` へ。文言は「アカウントとすべてのデータを削除」。local のときは今までどおり。

**テスト**: `withUser` の4つの分岐、各ルートの 401・403・400・413・404・正常（Repository はモック）、ID の形の拒否、`getRepositoryFor` の組み合わせの例外、`ServerRepository` の各メソッドが正しい URL・メソッド・本文で fetch すること（fetch はモック）。DB は使わない。

### T10c の追補：レビューの指摘への対応（2026-12-21）

`/codex:adversarial-review --base 827df48~1` の4件の指摘。1・2は Claude が修正済み（30a52d7）、3・4は以下の仕様で直す。
1. 登録の記録は、月ごとの勤務表（`下書きID-YYYY-MM`、`monthScheduleId`）に付ける。登録画面は始める前に `prepareSchedules` で勤務表を下書きの状態で保存する（サーバーでは外部キーのため勤務表が先に要る）。
2. `AUTH_BACKEND=better-auth` は `DATA_BACKEND=neon` と組でしか使えない（メモリの保存先は全員で1つのため）。保存の API は 500 で止まる。

**3. 端末の下書きを、前のアカウントに見せない（server のときだけ）**
- 端末の下書き（IndexedDB）と切り出し位置（`LAST_CROP_KEY`）には、持ち主が無い。セッションが切れて別のアカウントでログインすると、前の人の下書きと写真が見える。同じ端末を2人で使うときだけ起きるが、写真が入るので防ぐ。
- 方式: 端末に「持ち主のユーザーID」を記録する（localStorage の `shiftocr.owner`）。画面を出す前に、ログイン中のユーザーIDと比べ、違えば端末のデータを全部消してから記録し直す。下書きの保存場所をアカウントごとに分ける方式は、呼び出し元が多く変更が広がるので採らない。
- `src/lib/services.ts`: `syncLocalOwner(userId): Promise<void>` を足す。持ち主が同じなら何もしない。違う（または未記録）なら `clearLocalData()` と `localStorage.removeItem(LAST_CROP_KEY)` をしてから `shiftocr.owner` を書く。消すのに失敗したら例外（持ち主は書き換えない）。`clearLocalData` は server のときも端末の `LocalRepository` を消す（server では使わないが、残っていれば消す）。
- 新規 `src/app/account-guard.tsx`（client）: `isServerBackend()` が偽なら、そのまま子を出す。真なら `authClient.getSession()` で利用者を確かめ、`syncLocalOwner` が終わるまで子を出さない（「確認中…」）。セッションが無ければ `/login?next=` へ移る。`syncLocalOwner` が失敗したら、子を出さずにエラーと再読み込みのボタンを出す。
- 使う場所: `src/app/layout.tsx` で全体を包む。`usePathname` が `/login` と `/privacy`（予定）のときは、そのまま子を出す（matcher は Next.js が静的な値を求めるので共有しない。保護しない画面を列挙する方が、画面が増えたときに安全側になる）。
- ログアウトでは持ち主を消さない（同じ人が再ログインしたら下書きを続けられる。端末のデータはログアウトで消す）。

**4. ログアウトの失敗を成功として扱わない**
- `src/app/account-menu.tsx`: 先に `authClient.signOut()` を呼び、例外か `{ error }` が返ったら、移動せず「ログアウトできませんでした。通信を確かめて、もう一度お試しください。」を出し、ボタンを戻す。成功したら `clearLocalData()` をし、失敗しても `/login` へ移る（持ち主の確認で、別のアカウントには見えないため）。ただし `/login?cleanup=failed` にして、ログイン画面で「端末のデータの一部を消せませんでした。」と知らせる。
- 設定画面のアカウント削除（`src/app/settings/page.tsx`）も同じ順と扱いにする（`DELETE /api/me` が成功した後のサインアウトの失敗は、セッションの行が連鎖で消えているので `/login` へ移ってよい）。

- 判断の部分は `src/lib/account.ts` に関数として切り出し、画面はそれを呼ぶだけにする（テストの環境は node で、画面の部品は試せないため）。例: `syncLocalOwner` の中身（持ち主の読み書きと消去を引数で受ける形）、`signOutAndClear({ signOut, clearLocalData })` が `"ok" | "signout_failed" | "cleanup_failed"` を返す、`guardTarget(pathname)`。

**テスト**: `syncLocalOwner`（同じ持ち主・違う持ち主・未記録・消すのに失敗で持ち主を書き換えない）、`signOutAndClear`（成功・`{ error }`・例外・後片付けの失敗）、`guardTarget`。DB とネットワークは使わない。

### T10d の仕様：本物の Google カレンダー（2026-12-21）

**前提（Google の公式資料で確認、2026-12-21）**
- 権限は `https://www.googleapis.com/auth/calendar.app.created`（アプリが作ったカレンダーと、その中の予定だけ）と `openid email`（登録先アカウントのメールを表示するため）。
- この権限で使えるのは calendars.insert / calendars.get / events.insert / events.get / events.update。**calendarList.list は使えない**ので、作ったカレンダーの ID はアプリ側で覚える（サーバーの設定に保存。端末に置くとログアウトで消え、同じ名前のカレンダーが増えるため）。
- 予定 ID は base32hex（小文字 a〜v と 0〜9）、5〜1024 文字、カレンダー内で一意。今の `shiftEventId`（例 `shift20261201s`）は条件を満たす（テストで固定する）。
- 既にある ID で insert したときの挙動（削除済みを含む）は資料に書かれていない。409 を受けたら events.get で確かめ、違えば（削除済みも）events.update で上書きする。
- GIS のトークンは、ボタンを押したとき（利用者の操作）に `requestAccessToken()` で取る。期限は短い（目安1時間）。ポップアップを閉じると callback が呼ばれないことがあるので、`error_callback` と時間切れ（2分）の両方で待ちを終える。

**1. トークン（新規 `src/lib/google-token.ts`、ブラウザ専用）**
- `https://accounts.google.com/gsi/client` を1回だけ読み込む。`google.accounts.oauth2.initTokenClient({ client_id: NEXT_PUBLIC_GOOGLE_CLIENT_ID, scope, login_hint, callback, error_callback })`。
- `connect(loginHint?: string): Promise<void>`: ボタンから呼ぶ。トークンと期限（`expires_in` から計算、60秒の余裕）をメモリにだけ置く（localStorage などに書かない）。要求された権限が足りなければ（`google.accounts.oauth2.hasGrantedAllScopes`）失敗にする。
- `getToken(): string`: 期限内ならトークン、無ければ `{ name: "HttpError", status: 401 }` の例外。`isConnected()`、`disconnect()`（`google.accounts.oauth2.revoke` は呼ばず、メモリから消すだけ）。
- GIS の読み込みと `window.google` は差し替えられる形にして、テストではモックする。

**2. カレンダー（新規 `src/adapters/calendar/google.ts`）**
- `class GoogleCalendarExporter implements CalendarExporter`（`name = "google"`）。コンストラクタで `{ getToken, fetch, loadRef, saveRef, timeZone }` を受ける（`loadRef/saveRef` は `{ account_email, calendar_id } | null` の読み書き）。
- `ensureCalendar()`: userinfo（`https://openidconnect.googleapis.com/v1/userinfo`）でメールを得る。覚えている ref のメールが同じなら calendars.get で存在を確かめ、あればそれを使う。404 か、ref が無い・メールが違うなら、calendars.insert（`summary: "シフト"`、`timeZone`）で作って saveRef。`{ calendarId, accountEmail }` を返す。
- `upsertEvent(calendarId, ev)`: events.insert（`id`、`summary`、終日なら `start.date/end.date`、時刻付きなら `start.dateTime/end.dateTime` と `timeZone`）。成功は "created"。409 なら events.get → 中身（summary・start・end）が同じで `status !== "cancelled"` なら "exists"、違えば events.update（`status: "confirmed"` を含める）で "updated"。
- エラー: 応答が ok でなければ `{ name: "HttpError", status }` を投げる。カレンダーの 404 は `{ name: "CalendarNotFound", status: 404 }`（`runExport` が作り直す）。403 で理由が `rateLimitExceeded` / `userRateLimitExceeded` なら status を 429 にする（再試行の対象）。トークンや応答の本文をエラー文に入れない。
- URL の ID は `encodeURIComponent`。すべての要求に `Authorization: Bearer`。

**3. 設定と配線**
- `Settings` に任意の `google_calendar?: { account_email: string; calendar_id: string } | null` を足す。サーバーの `/api/settings` の zod も受け付ける（calendar_id は 256 文字まで、メールは email 形式）。設定画面の保存で消さない（既存の値を引き継ぐ）。
- `src/lib/services.ts`: `NEXT_PUBLIC_CALENDAR_BACKEND=google` のとき `getCalendarExporter()` は `GoogleCalendarExporter`（loadRef/saveRef は `getRepository()` の設定を読み書き、timeZone も設定から）。mock のときは今のまま。
- 登録画面（`src/app/export/[id]/page.tsx`）: google のときは、読み込み時に `ensureCalendar` を呼ばない。「Googleカレンダーに接続」ボタンを出し、押したら `connect(ログイン中のメール)` → `ensureCalendar` → メールを表示して登録ボタンを有効にする。登録の途中で 401 になったら、もう一度接続するボタンを出す。
- `src/lib/export.ts` の 401 の文言を「Googleへの接続の期限が切れました。もう一度接続してください」に変える。

**4. あなたが Google Cloud でやること（コードの外）**
- 「Google Calendar API」を有効にする。
- OAuth 同意画面のデータアクセスに `calendar.app.created` を足す。テストユーザーに利用者のメールを入れる（公開前のテスト状態のまま使う）。
- OAuth クライアントの「承認済みの JavaScript 生成元」に `http://localhost:3000` と本番の URL を入れる。

**テスト**: GoogleCalendarExporter（ref あり・無し・メール違い・カレンダー 404 で作り直し・insert 成功・409 で同じ／違う／削除済み・403 の rate limit を 429 に・その他のエラーで本文を漏らさない）、google-token（期限、権限不足、error_callback、時間切れ）、`shiftEventId` が base32hex の条件を満たすこと、設定の zod が `google_calendar` を受けて保存で消えないこと。fetch と GIS はモック。ネットワークは使わない。

### T10d の追補：レビューの指摘への対応（2026-12-21）

Codex の adversarial review（`--base 899cced`）の3点。どれもコードで事実を確かめた。

**1. 再開で予定が2つのカレンダーに分かれる（high）** — `src/lib/export.ts`
- 原因: 途中で 401 になり、別の Google アカウントで接続し直すと、`ensureCalendar` は新しいカレンダーを返す。`runExport` は「成功」の記録を見て送り直さないので、前半は古いカレンダー、後半は新しいカレンダーに入り、それでも「すべて完了」になる。走っている途中でカレンダーを作り直した場合（404）も、作り直す前に送った分が消えたカレンダーに残る。
- 方針: **記録を信じず、毎回確かめる。** 予定 ID はシフトから決まり、upsert は何度送っても重複しない（あれば "exists"）ので、送り直しても安全。費用は1件あたり最大2回の要求で、1か月30件ほどなら問題ない。カレンダー ID を記録に足す方法（表の変更が要る）は採らない。
- 変更:
  - 全件が「成功」なら、今までどおり何も送らずに返す（完了の画面はそのまま）。
  - 1件でも「成功」以外があれば、**「成功」の予定も含めて全件を先頭から送る**（今は `succeeded` を飛ばしている）。送る前に今までどおり `pending` を記録する。
  - 走っている途中でカレンダーを作り直したら（`not_found` → `ensureCalendar` のやり直し）、その予定を送り終えたあと**先頭からやり直す**（作り直す前に送った分を、新しいカレンダーにも入れるため）。作り直しは1回の実行で1回まで（今は予定ごとに1回）。2回目の `not_found` は `failed`。
- 変えないこと: エラーの分類、再試行と待ち時間、中断の扱い（処理中の予定まで保存し、残りは `pending`）、`onProgress` の呼び方。
- テスト（`tests/export.test.ts`）: 一部成功のあとの再実行で全件を送り、最後に全件「成功」になる。6件目でカレンダーを作り直すと、1〜5件目も新しいカレンダーに入る（作り直しで中身が空になる exporter をテストの中で作る）。作り直しが2回目なら `failed`。既存の「書き込み後の応答が不明」のテストの呼び出し回数は、全件を送り直す数に直す。

**2. 登録し直すと、Google カレンダーで足した情報が消える（high）** — `src/adapters/calendar/google.ts`
- 原因: 409 のあと中身が違うとき、`events.update`（PUT）で予定をまるごと置き換えている。利用者が書いたメモ・場所・通知が消える。
- 変更: PUT をやめて **`events.patch`（PATCH）** にし、アプリが決める項目（`summary`、`start`、`end`、`status: "confirmed"`）だけを送る。PATCH は入れ子のオブジェクトも中身を足し合わせるので、終日と時刻付きが入れ替わったときに古い値が残らないよう、使わない側を `null` で消す（終日: `{ date, dateTime: null, timeZone: null }`、時刻付き: `{ dateTime, timeZone, date: null }`）。戻り値は今までどおり "updated"。
- ETag による同時編集の検出はしない（利用者は1人で、上書きするのはアプリの項目だけになるため）。
- テスト（`tests/google-calendar.test.ts`）: 中身が違うときに PATCH を送り、本文にアプリの項目だけがある（`description` などが無い）。終日↔時刻付きで、使わない側が `null`。

**3. カレンダーを作った直後に保存に失敗すると、もう1つ作る（medium）** — `src/adapters/calendar/google.ts`
- 原因: `calendars.insert` が成功したあと `saveRef` が失敗すると、ID が失われる。やり直すと ref が無いので、また作る。
- 変更: 作った ref を、保存が成功するまでモジュールの変数（`unsaved`。テストのためにコンストラクタの任意の引数で差し替えられる形）に持つ。`ensureCalendar` は、`unsaved` のメールが今のアカウントと同じなら `loadRef()` より先にそれを使う。calendars.get で存在を確かめ、あれば `saveRef` をやり直して、成功したら `unsaved` を消す。404 なら今までどおり作る。
- 同時に2つのタブで初めて接続した場合の重複は扱わない（利用者は1人で、まれなため）。
- テスト: 作成のあと `saveRef` が失敗 → やり直しで calendars.insert を呼ばず、同じ ID を保存する。`unsaved` のメールが違えば使わない。

### T10e：公開（2026-12-21）

**コードの側（済み）**: `vercel.json` で関数を `sin1` に置く。`/privacy`（ログイン不要。`proxy.ts` の対象外、`AccountGuard` の `guardTarget` でも除外済み）に、保存する場所と消し方を書く。ログイン画面からリンクする。

**Vercel の環境変数（Production）**

| キー | 本番の値 | 注意 |
|---|---|---|
| `OCR_PROVIDER` | `gemini` | |
| `OCR_ENABLED` | `true` | 緊急停止は `false` にして再デプロイ |
| `OCR_DAILY_LIMIT_PER_USER` / `OCR_DAILY_LIMIT_GLOBAL` | `20` / `50`（手元と同じ） | |
| `GEMINI_API_KEY` | 本物の鍵 | 秘密（Sensitive にする） |
| `GEMINI_MODEL` | 空でよい | |
| `NEXT_PUBLIC_DATA_BACKEND` | `server` | ビルド時に埋め込まれる。変えたら再デプロイ |
| `DATA_BACKEND` | `neon` | |
| `AUTH_BACKEND` | `better-auth` | 上2つと組で変える |
| `NEXT_PUBLIC_CALENDAR_BACKEND` | `google` | ビルド時に埋め込まれる |
| `CALENDAR_BACKEND` | `mock` | サーバー側は使わない |
| `DATABASE_URL` | 本番用の Neon の pooled 接続文字列 | 秘密。手元の開発用とは別のブランチにする |
| `AUTH_SECRET` | 新しく作った値（手元と同じ値にしない） | 秘密 |
| `BETTER_AUTH_URL` | `https://<本番のドメイン>` | 末尾に `/` を付けない |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | 手元と同じ OAuth クライアント | SECRET は秘密 |
| `ALLOWED_EMAILS` | 開発者と利用者のメール | 個人情報なので秘密（Sensitive にする） |
| `INITIAL_LEGEND_JSON` | 本物の凡例（1行の JSON） | `NEXT_PUBLIC_` を付けない |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | `AUTH_GOOGLE_ID` と同じ値 | |
| `DATABASE_URL_TEST` / `MOCK_OCR_SAMPLE` | 入れない | 開発専用 |

**手順**
1. 本番の DB に表を作る: `DATABASE_URL_PROD=<本番の接続文字列> npx tsx scripts/db-migrate.ts --target prod`（接続文字列はファイルに書かない）。
2. 上の環境変数を入れて、再デプロイする（`NEXT_PUBLIC_` は入れた後のビルドでしか効かない）。
3. Google Cloud の OAuth クライアントに、生成元 `https://<本番のドメイン>` と、リダイレクト URI `https://<本番のドメイン>/api/auth/callback/google` を足す。
4. 本番で通しの確認: ログイン → 許可リスト外のアカウントが弾かれる → 撮影・読み取り → 確認 → Google カレンダーに登録 → ログアウト → アカウント削除。

### 凡例の初期値（本物を git に入れない、2026-12-21）
- 本物の凡例は職場を特定できるので、`INITIAL_LEGEND_JSON`（サーバーの環境変数、1行の JSON）に置く。`src/lib/server/initial-legend.ts` が zod で検証し、無い・壊れているときは架空の `DEFAULT_LEGEND` を返す。
- `GET /api/legend/initial`: ログインした許可済みの人にだけ返す（`Cache-Control: no-store`）。ブラウザは端末に凡例が無いときだけ受け取り、`LocalRepository.seedLegend()` で保存する（履歴には残さない）。`NEXT_PUBLIC_` には絶対に入れない（ブラウザ向けのコードに埋め込まれ、誰でも読めるため）。
- Neon に移ったら（T10b・T10c）、初回ログインで `workplaces.legend` に同じ値を入れる。
- モックの読み取りは、`MOCK_OCR_SAMPLE`（`data/` 以下の JSON だけ）があればそれを返す。本物の凡例と本物の見本は組で使い、無ければ架空の凡例と架空の見本の組になる。

### 確認画面の1日の行を簡単にする（2026-12-22、`docs/note.md` の1）

**理由**: 利用者が確かめたいのは「記号が正しく読めたか」だけ。時刻は凡例（設定画面）で決まるので、毎日の行には要らない。今の行は状態・記号・時刻の入力が並び、1日で画面の半分ほどを使うため、スマホでは1か月を見渡せない。

**方針**: 1日を**1行**にし、時刻と細かい操作は行ごとの「詳細」に畳む。機能は減らさない（例外の日の時刻変更、状態の変更、行の削除は「詳細」の中に残す）。

**対象**: `src/components/review/DayRow.tsx` だけ（`Props` は変えない）。必要なら `src/lib/review-view.ts` に表示用の純粋関数を足し、`tests/review-view.test.ts` でテストする。

**1行に出すもの**（左から。幅 360px のスマホで折り返さない）
1. 日付と曜日（`formatDay`、例 `12/1（月）`）。土曜は青、日曜は赤の文字。
2. 記号の入力（今と同じ `list="legend-labels"` の入力、確定は blur と Enter）。幅は4文字ほど。
3. 補助の表示: `sub_label`（例「出」）と `title_suffix`（例「祝給」）を小さな札で出す。無ければ出さない。
4. 状態の札: `work` 以外のとき（休み・有給・未記入・不明）だけ、`STATUS_LABELS` の文字を小さな札で出す。
5. 「確認した」チェック: `needsReview(day)` の日だけ。ラベルは画面上は ✓ の形でもよいが、`aria-label="確認した"` を付ける。
6. 「詳細」ボタン（`aria-expanded` を付ける）。押すと行の下に詳細が開く。

- 行の色（`dayTone`）と左の線は今のまま。`手動で変更` の札は、1行に収まらなければ詳細の中に移してよい（色で分かるため）。
- 検証の指摘（`day.flags`）は、ある日だけ1行の**下**に今と同じ色で出す（詳細を開かなくても見える）。

**詳細の中に出すもの**（今の行の中身をそのまま移す）
- 状態の選択、時刻の変更範囲（この日だけ／凡例にも反映）、開始・終了、翌日終了、`手動で変更` の札、削除ボタン。
- 開閉の状態は行ごとの `useState`（既定は閉じる）。ただし、`flags` に `error` がある日は最初から開く（時刻の直しが要ることが多いため）。

**変えないこと**: 編集の種類（`Edit`）と呼び方、確認の流れ（強調行をすべて確認 → 「この月の内容で正しい」）、ページ側（`page.tsx`）、ラベルの文言（「状態」「記号」「開始」「終了」「翌日終了」「確認した」「削除」）。

**完了条件**: `npm test`・`npm run typecheck`・`npm run build` が通る。通しテスト（`npm run e2e`）が通る。

### 通しテスト（Playwright）で見つかった不具合（2026-12-17）
`npm run e2e`（読み取りはモック）と `E2E_REAL_OCR=1 npm run e2e`（本物のGemini）で、PC・スマホ相当の両方を通した。モックでは通ったが、本物で2件の不具合が出た。
1. **見出しの代わりに同僚の行を送っていた（個人情報）**。画面は解析用に長辺1200pxへ縮小した画像で罫線を検出する。その大きさでは表の上端の二重線（約4px間隔）が1本にまとめられ、平均した位置（インクの無い所）を指したため、見出しを見失い、1人目の行を見出しとして送った。Nodeの実験は等倍（1125×1490）だけで、この大きさを試していなかった。
   - 修正: 近い2本は平均せず先の1本を残す。検出は常に長辺約1200pxに縮小して行う。**見出しの上に表の縦線が並んでいたら（＝人の行を選んでいる）提案をやめて手動選択に戻す**安全網を追加。
   - 確認: 563〜3576pxの9段階の大きさで12人全員を試し、すべて正しいか、提案なし（手動へ）になった（`scripts/grid-scales.ts`）。誤った見出しを返す大きさは無くなった。通しテストに「送った画像から曜日が28日以上読めること」（見出しが入っている証拠）を追加。
   - 影響: 修正前の本物の通しテストで、1人目の行（名前とシフト）を含む画像を Gemini に計5回送った（有料枠）。
2. **年月が1か月ずれる**。切り出しに表題が無いと、Geminiは画面の手がかり（既定=翌月）に従い 2027-01 と返した。さらに曜日の項目が任意だったため曜日を返さず、ずれを検出できなかった。
   - 修正: Geminiの出力で曜日を必須にし、見出しから読むよう指示。`src/domain/yearMonth.ts` で、読めた曜日がすべて合う月を近い順に探し、根拠（表題）が無いときはその月に付け替えて下書きを作る（年月の確認はユーザーに求めたまま）。

## M2：共有リンク（2026-12-22 決定）

状態: 2026-12-22 に本番へ公開し、本番での通し確認（発行・受け手のページ・ICS・Googleの予定追加・無効化）まで済み。初期ゴール（M1＋M2）を達成。

要件 F8。F9 の「表記名」「本人用のタイトル書式」は作らない（タイトルは「記号＋勤務」で決定済みで、共有にも名前を出さないため。2026-12-22 決定）。

### 決めたこと
- **範囲**: 勤務の予定だけ（有給・休みは共有しない）。
- **タイトル**: `勤務 <記号>`（例「勤務 D」）。記号が無ければ `勤務`。`title_suffix`（祝給など）は付けない。名前・職場名は入れない。
- **単位**: 確定した勤務表（1か月）ごとに1本。期限は発行から7日（固定）。いつでも無効にできる。同じ月に何本でも作れる。
- **中身は常に最新**: 受け手のページは開くたびに、その時点の勤務表から作る。持ち主が勤務表を直せば、次に開いたときに反映される（受け手が取り込み済みの予定は変わらない。画面に書く）。
- **ローカルの保存先（`NEXT_PUBLIC_DATA_BACKEND=local`）では使えない**: 受け手がサーバーから読むため。画面に共有のボタンを出さない。サーバー側は memory の実装を持つ（単体・API のテスト用）。

### トークン（`src/lib/server/share-token.ts`）
- `createShareToken()`: `crypto.randomBytes(32)` を base64url（43文字、256ビット）。
- `hashShareToken(token)`: SHA-256 の16進（64文字）。DB にはこれだけを保存する。
- `isShareToken(value)`: `/^[A-Za-z0-9_-]{43}$/`。
- トークンは発行の応答で1回だけ返す。あとから見せる手段は無い（失くしたら作り直す）。

### 共有用の予定（`src/domain/share.ts`、純粋関数）
- `buildShareEvents(days, timeZone): CalendarEventInput[]`: `buildEvents(days, { timezone: timeZone, register_full_leave: false, half_day_end: "13:00" })` の時刻付き（勤務）だけを取り、`summary` を上の書式に置き換える。予定 ID は本人用と同じ（`shiftEventId`）。
- `googleAddUrl(event): string`: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=<summary>&dates=<開始>/<終了>&ctz=<timeZone>`。日時は `YYYYMMDDTHHMMSS`（現地時刻、`Z` なし）。`URLSearchParams` で組み立てる。

### 保存（`src/ports/share.ts` の `ShareStore`、`src/adapters/share/{neon,memory}.ts`）
```ts
interface ShareLink { id: string; schedule_id: string; year_month: string; created_at: string; expires_at: string; revoked_at: string | null }
interface ShareStore {
  create(userId: string, scheduleId: string, tokenHash: string, expiresAt: Date): Promise<ShareLink | null>; // 勤務表が無い・未確定なら null
  list(userId: string): Promise<ShareLink[]>;                       // 新しい順。期限切れ・無効も含める
  revoke(userId: string, id: string): Promise<boolean>;             // 本人の行だけ。無ければ false
  resolve(tokenHash: string, now: Date): Promise<{ year_month: string; days: ResolvedDay[]; timezone: string } | null>;
  hit(key: string, windowStart: Date): Promise<number>;             // 回数制限。加算後の回数
}
```
- Neon: `share_links`（作成済み）を使う。`resolve` は `share_links` と `schedules`（`status = 'confirmed'`）と `profiles`（timezone、無ければ既定）を結合し、`revoked_at is null and expires_at > now` のものだけ。すべての本人用の SQL に `user_id = $1`。
- `config.ts` に `getShareStore()`（`DATA_BACKEND=neon` なら Neon、それ以外は memory。memory は `MemoryRepository` の勤務表を見る）。
- 表の追加（`db/migrations/003_share.sql`）: `share_rate_limits (key text, window_start timestamptz, count int not null, primary key (key, window_start))`。`share_links.expires_at` を `not null` にする（今は行が無いので安全）。

### API
- `POST /api/shares`（ログイン必須、`withUser`）: 本文 `{ scheduleId }`。確定済みの本人の勤務表なら 201 `{ id, token, expires_at }`。それ以外は 404。
- `GET /api/shares`（ログイン必須）: 一覧（トークンは含まない）。
- `DELETE /api/shares/[id]`（ログイン必須、Origin の確認あり）: 無効にする。204、無ければ 404。
- `POST /api/share`（ログイン不要。受け手用）:
  - Origin が自分のサイトでなければ 403（`isSameOrigin`）。
  - 回数制限: 送信元の IP（`x-forwarded-for` の先頭、無ければ `unknown`）を `AUTH_SECRET` と合わせて SHA-256 にしたものを鍵にし、10分ごとの窓で30回まで。超えたら 429。IP そのものは保存しない。1日より古い窓は、ついでに消す。
  - 本文 `{ token }`。形が違う・見つからない・期限切れ・無効・未確定は、すべて同じ 404 `{ error: "invalid" }`（理由を区別させない）。
  - 成功は 200 `{ year_month, events }`（`buildShareEvents` の結果。日付・時刻・タイトルだけ）。
  - トークン・IP・中身をログに出さない。
- 応答ヘッダー（`next.config.mjs` の `headers()`、`/share` と `/api/share`）: `Cache-Control: no-store`、`Referrer-Policy: no-referrer`、`X-Robots-Tag: noindex, nofollow`。

### 画面
- **受け手のページ `/share`**（ログイン不要。`proxy.ts` の対象外、`guardTarget` で除外、右上のロゴは出さない）:
  - `location.hash` からトークンを取り、`POST /api/share`。トークンは URL の `#` 以降にあるので、サーバーのログや Referer に残らない。
  - 見出しは固定の「シフトの共有」（名前を出さない）。年月と予定の一覧（日付・曜日・時刻・タイトル）。
  - 「ICSをダウンロード」（`buildIcs`、カレンダー名「シフト」、ファイル名 `shift-<年月>.ics`）と、予定ごとの「Googleカレンダーに追加」（`googleAddUrl`、新しいタブ、`rel="noopener noreferrer"`）。
  - 「取り込んだ予定は、共有が無効になっても消えません。シフトが変わったら、もう一度取り込んでください。」と書く。
  - 無効なときは「このリンクは無効です」だけ。429 のときは「しばらくしてから、もう一度開いてください」。
- **発行（ホームの「登録済み」）**: サーバー保存のときだけ、各月に「共有リンクを作る」ボタン。押すと `POST /api/shares` → `<origin>/share#<token>` を表示し、「コピー」ボタン（`navigator.clipboard`）と「7日間有効。あとから表示はできません。無効にするには設定へ」を出す。
- **一覧と無効化（設定）**: サーバー保存のときだけ「共有リンク」の欄。月・作成日時・期限・状態（有効／期限切れ／無効）と、有効なものに「無効にする」。

### テスト
- 単体: トークン（長さ・形・ハッシュの一致・毎回違う）、`buildShareEvents`（勤務だけ・タイトル・付記を付けない・翌日終了）、`googleAddUrl`（日時の書式・文字のエンコード）、memory の `ShareStore`（未確定は作れない・他人の無効化はできない・期限切れと無効は resolve しない）。
- API: 発行（未ログイン 401・他人の勤務表 404・未確定 404）、受け手（Origin 違い 403・形が違う／無い／期限切れ／無効が同じ 404・31回目が 429・成功時に名前や記号以外の付記が無い）、ヘッダー。
- DB（`npm run test:db`）: Neon の `ShareStore` で、他人の行を一覧・無効化できない、利用者の削除で共有も消える、回数の加算が同時でも正しい。

### M2 の追補：レビューの指摘への対応（2026-12-22）

Codex の adversarial review（`--base dc6782a`）の3点。どれもコードで事実を確かめた。

**1. 共有の予定の UID が、持ち主が違っても同じになる（high）**
- 原因: 共有用の予定 ID は `shiftEventId`（日付と種類だけ）。ICS の UID になるので、受け手が2人分を同じカレンダーに取り込むと、同じ日の予定が重なって上書きされうる。
- 変更:
  - `ShareStore.resolve` の戻り値に `user_id` と `schedule_id` を足す（API の応答には出さない）。
  - `POST /api/share` で、`SHA-256(秘密の値 + ":share-uid:" + user_id + ":" + schedule_id)` の16進の先頭16文字を接頭辞にする。秘密の値は回数制限と同じもの。勤務表ごとに決まるので、リンクを作り直しても変わらない。持ち主は推測できない。
  - `buildShareEvents(days, timeZone, yearMonth, uidPrefix)`: 予定 ID を `share<uidPrefix><shiftEventId>`（英小文字と数字だけ）にする。
- テスト: 持ち主か勤務表が違えば ID が違い、同じなら同じ（リンクを作り直しても同じ）。応答に user_id・schedule_id が無い。

**2. リンクが、共有した月の外の日を見せうる（high）**
- 原因: リンクは勤務表の ID にだけひも付く。勤務表の保存 API は `year_month` の変更と、月の外の日付を受け付けるので、発行後に月が変わったり、別の月の日が混じったりすると、新しく共有を決めないまま見せてしまう。
- 変更:
  - `db/migrations/004_share_month.sql`: `share_links` に `year_month text` を足し、今ある行は `schedules` から埋めて `not null` にする。
  - `create` は、発行したときの勤務表の `year_month` を保存する。
  - `resolve` は、勤務表の今の `year_month` がリンクの `year_month` と同じときだけ返す（違えば無効と同じ扱い）。返す `year_month` はリンクのもの。
  - `buildShareEvents` は、開始日がその月にある勤務だけを返す（月の外の日は捨てる。前月末からの夜勤の翌日終了は、開始日が前月なので入らない）。
  - memory の実装も同じ動きにする。
- テスト: 発行後に勤務表の年月を変えると無効になる。月の外の日が混じっても返さない（単体・API・DB）。

**3. 受け手の ICS が、存在しない時刻の予定を黙って落とす（medium）**
- 原因: `/share` の ICS は `buildIcs` を使い、夏時間で存在しない時刻の予定を、知らせずに除いている。持ち主が確定後にタイムゾーンを変えると起こりうる。
- 変更: `buildIcsWithReport` を使い、除いた予定があれば「<日付> は夏時間の切替で時刻が存在しないため、ICSに入っていません。」をダウンロードの後に出す（持ち主の登録画面と同じ書き方）。
- テスト: 除いた予定があるときの文言は、文言を作る小さな純粋関数にして単体テストする（`src/domain/share.ts` に `skippedNotes(events, skipped)` など）。

## 画面のデザイン「勤務表」（2026-12-22）

利用者がスマホで、紙のシフト表と見比べながら使う。紙と同じ「罫線で区切った1枚の表」を全画面の形にする。機能・データの処理・文言・読み上げ用の名前は変えない。

- **置き場所**: 色と共通の部品は `src/app/globals.css` だけで決める。画面側は部品のクラスと配置だけを書き、色コードや Tailwind の既定色（teal・slate など）を直接使わない（切り出しの枠の青と橙は、写真の上で見分けるための色なので例外）。
- **色**: 紙 `#FFFFFF`、地 `#EEF2F5`、表の見出し `#E1E9EF`、罫線 `#C9D3DB`、文字 `#1D2B36`、補足 `#4F606D`、操作 `#1F5673`、要確認 `#FFF0C2`、誤り `#FBE9E7`、手動で変更 `#E3EEF5`。
- **文字**: BIZ UDPゴシック（400・700）。`next/font/google` がビルドのときに取り込み、アプリ自身から配る（利用者のブラウザは Google に接続しない）。
- **部品**:
  - `sheet`: 罫線で囲んだ白い面。影は付けない。`sheet-head` は表の見出しの帯、`sheet-row` は罫線で区切った行。
  - `btn`（枠線）、`btn-primary`（塗り）、`btn-danger`（赤い文字）。塗りは「その画面で次に押すもの」だけに使う。押す場所の高さは44px以上。
  - `field`（入力欄。iPhone で拡大されないよう16px）、`check`（チェックと文言の組）、`notice`（要確認・誤りの帯）、`link`。
- **上の帯**: 操作の色で塗り、ロゴとアプリ名を出す。ホームでは見出し（h1）、撮影・設定・過去の記録・プライバシーでは押せない表示（ページ内に「ホームに戻る」があり、処理中は隠すため）、ほかの画面ではホームへのリンク。ログインと `/share` には出さない。
- **確認画面**: 日の一覧は、すき間のない1枚の表。日付の列を縦の罫線で区切る。スマホでは画面の端から端まで使う。行の色と左の線（`dayTone`）の意味は今と同じ。
- **撮影**: 「1 / 3」の下に3段の進み具合を出す（飾りなので読み上げない）。

### 過去の記録（2026-12-22）

- ホームの「登録済み」には、最新の月の1件だけを出す。最新は**対象の年月**で決める（確定した日時ではない）。同じ月が複数あるときは、あとに確定したもの。
- それ以外の記録があるときだけ「過去の記録を確認する」を出し、`/history` に移る。`/history` には残りを新しい月から順に並べ、ホームと同じ行（`RegisteredRow`、共有リンクの作成を含む）を使う。
- 分け方は `src/lib/records.ts` の `splitRecords`。保存先と API は変えない。`/history` はログインが必要な画面なので、`src/proxy.ts` の対象に入れる。
- `sheet` の列は `minmax(0, 1fr)` にする。中の入力欄が面を押し広げ、スマホで画面ごとずれるのを防ぐ。
