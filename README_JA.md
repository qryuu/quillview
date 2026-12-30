# QuillView

<div align="right">

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![CI](https://github.com/qryuu/quillview/actions/workflows/ci.yml/badge.svg)](https://github.com/qryuu/quillview/actions/workflows/ci.yml)
[![日本語](https://img.shields.io/badge/Language-%E6%97%A5%E6%9C%AC%E8%AA%9E-blue.svg)](#)
[![English](https://img.shields.io/badge/Language-English-lightgrey.svg)](./README.md)

</div>

**Antigravity・クラウド版 Meta Muse と内蔵 MCP で双方向連携する、コード・Markdown・CSV 向け軽量マルチOS ネイティブビューア＆簡易ライター。**

QuillView は、Electron・React・TypeScript で構築されたオープンソースの軽量デスクトップアプリです。AI コーディングエージェントがコード編集や Git 運用を主導する開発スタイルに合わせて、リッチな Markdown 閲覧、10,000 行規模の Shift_JIS / UTF-8 CSV 編集、コードの差分（Diff）ハイライト、インライン指摘の構造化プロンプト出力、そして内蔵 MCP（Model Context Protocol）サーバーによる双方向連携を軽快に行えます。

---

## 主な特徴

- **Markdown ビューア ＆ 分割エディタ**
  - `marked` + 厳格な `DOMPurify` サニタイズによる GFM（表・タスクリスト・取り消し線）表示。
  - 外部 CDN 不要のローカル `KaTeX` 数式レンダリング（`$...$` / `$$...$$`）。
  - `securityLevel: 'strict'` のサンドボックス環境での `Mermaid` 図レンダリング。
  - カスタムプロトコル `quillview-asset://` によるワークスペース内ローカル画像表示。
  - 段落クリック選択によるピンポイントなレビュー指摘。
- **10,000 行仮想スクロール CSV グリッド ＆ 文字コードエンジン**
  - RFC 4180 準拠のクリーンルームパーサ／シリアライザ（クォート内改行・不揃い列に対応）。
  - 固定行高の仮想スクロールで `10,000+` 行の大規模 CSV も軽快に操作可能。
  - 数値認識ソート、全体／列別フィルタ、前後移動・自動スクロール付きのセル検索。
  - ソート・フィルタ中でも安全に元行（`CsvRow.index`）を直接編集できるインラインセル編集。
  - `UTF-8` / `UTF-8 BOM` / `Shift_JIS (CP932)` の自動判定・再読込・変換に対応（Shift_JIS で表現できない文字がある場合は明示的な損失保存確認ダイアログを表示）。
- **コードビューア・行エディタ ＆ 差分（Diff）オーバーレイ**
  - マルチ言語対応の軽量シンタックスハイライト（TypeScript / JavaScript / Python / JSON / HTML / CSS / Markdown / Shell / YAML）。
  - 行範囲選択、インライン行編集、統合／左右分割の差分（Diff）表示。
- **リアルタイムファイル監視 ＆ 自動リロード**
  - ネイティブ `fs.watch` ＋デバウンス＋ SHA-256 自己書込抑止。
  - Antigravity 等の外部ツールがファイルを更新すると即座に自動リロード＆差分ハイライト表示。未保存編集がある場合は上書きせず競合バナー（差分表示／再読込／現在の編集を維持）を表示。
- **内蔵 MCP サーバー（Antigravity ＆ クラウド版 Meta Muse 対応）**
  - ローカルループバック（`127.0.0.1`）HTTP JSON-RPC 2.0 MCP サーバー（`POST /mcp`, `OPTIONS /mcp`, `GET /health`）＋スタンドアロン `quillview-mcp` stdio ブリッジ。
  - **ローカル Antigravity 連携**: `mcp-endpoint.json` による自動検出で、開いているタブ・選択範囲・指摘コメントをリアルタイム共有。
  - **クラウド版 Meta Muse リモート MCP**: Bearer トークン認証（自動生成・表示切替・コピー対応）、秘密トークンをチャットに残さない安全な 2 ステップ保管庫登録フロー、Tailscale Funnel / Cloudflare Tunnel 切替ガイド、MCP ツールアノテーション（`readOnlyHint` / `destructiveHint`）、ディスクを勝手に上書きしない安全な編集提案ツール（`propose_file_edit`）、ローカルファイル不要のインメモリ・プレビュータブ（`open_preview_tab` ＋名前を付けて保存）を搭載。
  - **許可外部フォルダ（`mcpAllowedRoots`）**: 厳格な `realpath` 境界チェックを維持したまま、AI アーティファクトフォルダ等の外部ディレクトリを安全に閲覧可能。
- **インライン指摘 ＆ 単発 AI アクション**
  - コード行・Markdown 段落・CSV セルへ指摘（`修正` / `質問` / `改善` / `メモ`）を付け、Markdown / JSON 形式の構造化プロンプトをワンクリック生成。
  - 単発 AI アクション機能はオフライン `mock` に加え、`gemini` および `openai-compatible`（LM Studio / Ollama 等のローカルループバック環境では API キー不要）に対応。
- **マルチランゲージ UI ＆ テーマ 3 択**
  - 拡張しやすい i18n 構成（`src/shared/i18n/`）で日本語・英語を標準搭載（OS ロケール自動判定、ネイティブメニューと UI のリアルタイム切替、辞書 1 ファイル追加で他言語拡張可能）。
  - `システム` / `ライト` / `ダーク` の 3 テーマ（OS カラースキームおよび Electron `nativeTheme` 連動）。

---

## アーキテクチャ概要

純粋なドメインロジック、共通契約・i18n、OS／MCP 制御、UI 描画を明確に分離しています：

```text
src/core/         純粋 TypeScript クリーンルームエンジン（encoding, csv, diff, highlighter, annotations, aiAction）
src/shared/       型安全 IPC 契約、preload 定義、拡張可能 i18n 辞書（en / ja）
src/main/         Electron Main、多言語ネイティブメニュー、サンドボックス BrowserWindow、fs.watch、パス境界ガード、HTTP MCP サーバー
src/mcp-stdio.ts  Antigravity 等ローカル MCP クライアント向け stdio-to-HTTP ブリッジ
src/renderer/     React 19 + Vite UI（3ペイン構成、仮想 CSV グリッド、Markdown/Mermaid/KaTeX、インスペクタ）
```

詳細な技術仕様・状態遷移図・OSS 設計方針は [`docs/DESIGN.md`](./docs/DESIGN.md) を参照してください。

---

## クイックスタート

### 前提環境

- **Node.js** `22+`（推奨 `24.x` LTS・EoL 済みの Node.js 20 は対象外）
- **npm** `10+`

Rust / Go / Python 等の追加ツールチェーンは不要です。

### インストール・ビルド・起動

```bash
# 1. 依存パッケージのインストール
npm install

# 2. 型チェック ＆ Main / Renderer ビルド
npm run typecheck
npm run build

# 3. QuillView を起動（同梱の samples フォルダを開く例）
npx electron . --workspace ./samples
```

### 自動テストの実行

```bash
# 単体テスト（コアエンジン・i18n）
npm run test:unit

# 結合テスト（ファイルサービス・監視・MCP JSON-RPC・認証）
npm run test:integration

# E2E GUI テスト（Playwright による Electron 実アプリ検証）
npm run test:e2e

# 全テスト一括実行
npm test
```

> **Linux ヘッドレス CI 補足**: E2E テストは `xvfb-run -a npm run test:e2e` で実行してください。

---

## MCP 連携セットアップ

### 1. ローカル AI エージェント（Antigravity 等）

QuillView 起動時に `127.0.0.1:39420` で MCP サーバーが立ち上がり、Electron の `userData` 配下に `mcp-endpoint.json` を自動出力します。

MCP クライアント設定に付属の stdio ブリッジ（`dist/electron/mcp-stdio.js`）を登録するだけで自動検出・接続されます：

```json
{
  "mcpServers": {
    "quillview": {
      "command": "node",
      "args": ["/path/to/QuillView/dist/electron/mcp-stdio.js"]
    }
  }
}
```

### 2. クラウド版 Meta Muse（Tailscale Funnel / Cloudflare Tunnel 経由）

1. QuillView 右下の **「設定」** → **「MCP Bearer トークン」** の **「自動生成」** を押して保存します。
2. ローカル MCP ポートを HTTPS トンネルで公開します（例：`tailscale funnel 39420` または `cloudflared tunnel --url http://127.0.0.1:39420`）。
3. 右ペイン **「MCP」タブ** から 2 ステップで安全に登録します：
   - **「1. Muse 登録用プロンプトをコピー（トークンなし）」** を押して Meta Muse のチャットへ送信（秘密トークンはチャット履歴に残りません）。
   - Meta Muse が安全な保管庫ページを表示したら、**「2. トークンのみコピー（保管庫入力用）」** を押して入力します。

### 利用可能な MCP ツール・リソース一覧

| 種別 | 名前 | 概要 |
|---|---|---|
| Tool（読取） | `get_open_files` | 開いているタブ一覧、アクティブタブ、文字コード、未保存／競合状態を取得 |
| Tool（読取） | `get_active_context` | アクティブタブの情報、選択中の行／段落／セル、指摘コメント、本文（任意）を取得 |
| Tool（読取） | `get_comments` | `filePath` や `status`（`open` / `resolved`）で絞り込んだ指摘一覧を取得 |
| Tool（書込） | `add_comment` | AI 側から行範囲・Markdown 段落・CSV セルへレビューコメントを追加 |
| Tool（書込） | `open_file_tab` | ワークスペース内（または許可外部フォルダ内）のファイルをタブで開き該当箇所を選択 |
| Tool（書込） | `propose_file_edit` | ディスクへ上書きせず未保存バッファのみ更新（人間が差分確認して保存する安全設計） |
| Tool（書込） | `open_preview_tab` | ローカルファイル不要で Markdown / CSV / コードのインメモリ・プレビュータブを表示・更新 |
| Resource | `quillview://tab/<relativePath>` | 開いているタブの最新バッファ内容を取得 |

---

## 設定・環境変数

外部 AI プロバイダやポート・言語等を環境変数で指定する場合は、`.env.example` を `.env` にコピーして設定します：

- `QUILLVIEW_WORKSPACE` — 起動時に開くワークスペースディレクトリ（任意）
- `QUILLVIEW_LOCALE` — 表示言語の上書き：`auto`（既定） | `ja` | `en`
- `QUILLVIEW_MCP_PORT` — 内蔵 MCP ポート（既定 `39420`、`0` で自動割当）
- `QUILLVIEW_MCP_AUTH_TOKEN` — リモート MCP クライアント向け Bearer トークン（任意）
- `QUILLVIEW_MCP_PUBLIC_URL` — トンネル公開 HTTPS URL（UI 表示用・任意）
- `QUILLVIEW_MCP_ALLOWED_ROOTS` — `open_file_tab` で許可する外部フォルダ（セミコロン区切り・任意）
- `QUILLVIEW_AI_PROVIDER` — `mock`（既定オフライン） | `gemini` | `openai-compatible`
- `QUILLVIEW_AI_MODEL` — 外部 API またはローカル LLM のモデル名
- `QUILLVIEW_AI_BASE_URL` — OpenAI 互換 API の Base URL（LM Studio の `http://127.0.0.1:1234/v1` 等、ループバック時は API キー空欄可）
- `QUILLVIEW_AI_API_KEY` — API キー（Git 管理外、ローカルの Electron `userData` のみに保存）

---

## マルチOS ビルド・配布

`electron-builder`（`electron-builder.yml`）によるマルチOS パッケージングに対応しています：

```bash
# 動作確認用の展開済みアプリバンドルを生成
npm run pack:dir

# 現在の OS 向け配布パッケージを生成
npm run dist:win    # Windows (x64 / arm64): *-setup.exe ＆ *-portable.exe
npm run dist:mac    # macOS (arm64):         *-mac-arm64.dmg ＆ *-mac-arm64.zip
npm run dist:linux  # Linux (x64 / aarch64): *.AppImage ＆ *.deb ＆ *.rpm
```

### GitHub Actions による自動リリース（デプロイ）フロー

- **継続的インテグレーション（`.github/workflows/ci.yml`）**: PR・`main` push ごとに `ubuntu-latest` / `windows-latest` / `macos-latest` の 3 OS で型チェック・ビルド・全自動テスト・`pack:dir` を実行します。
- **自動リリース（`.github/workflows/release.yml`）**: バージョンタグ（`v*.*.*`）の push で起動します：
  ```bash
  # 例: package.json のバージョン更新 → タグ付け → push
  npm version 0.1.0 --no-git-tag-version
  git add package.json package-lock.json
  git commit -m "chore: release v0.1.0"
  git tag v0.1.0
  git push origin main --tags
  ```
  タグと `package.json` のバージョン一致検証・テスト通過後、3 OS 並列でインストーラーを生成し、`SHA256SUMS.txt` を自動作成して **GitHub の Draft Release（下書き）** を作成します。内容確認後に「Publish release」を押すだけで公開完了です。

> **未署名 OSS ビルドの初回起動について**: 初期リリースは未署名ビルド（`CSC_IDENTITY_AUTO_DISCOVERY=false`）＋ `SHA256SUMS.txt` 添付で配布します。Windows で SmartScreen が表示された場合は「詳細情報 → 実行」、macOS の Gatekeeper では `xattr -cr /Applications/QuillView.app` を実行してください。

---

## セキュリティ・コントリビューション

- セキュリティモデル・脆弱性報告手順: [`SECURITY.md`](./SECURITY.md)
- コントリビューション手順・クリーンルーム方針: [`CONTRIBUTING.md`](./CONTRIBUTING.md)

---

## ライセンス

[MIT License](./LICENSE) の下で公開されています。
