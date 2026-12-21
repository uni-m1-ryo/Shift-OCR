# シフトOCR

紙のシフト表を写真に撮り、自分のシフトをGoogleカレンダー（またはICS）に登録するアプリ。

- 要件: [docs/requirements.md](docs/requirements.md)
- 設計・作業の分け方・実験記録: [docs/DESIGN.md](docs/DESIGN.md)
- レビュー記録: [docs/review-log.md](docs/review-log.md)
- 導入したアプリ・ツールの記録: [docs/tools.md](docs/tools.md)

## 開発

```
npm install
cp .env.example .env.local   # 値を入れる（.env.local はコミットしない）
npm run dev                  # 開発サーバー
npm test                     # テスト（vitest。設定は config/vitest.config.ts）
npm run typecheck
```

外部サービス（Gemini・Supabase・Google）は `src/ports` の差し替え口越しに使い、既定はモック。切り替えは環境変数（`.env.example` 参照）。

## フォルダ

| フォルダ | 内容 |
|---|---|
| `src/` | アプリ本体（domain / ports / adapters / app） |
| `tests/` | テストと正解データ |
| `config/` | ツールの設定 |
| `scripts/` | 開発用スクリプト |
| `docs/` | 文書（要件・設計・検証キット） |
| `data/` | 手元専用の画像（git管理外） |
