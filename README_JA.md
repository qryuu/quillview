# QuillView

<div align="right">

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![CI](https://github.com/qryuu/quillview/actions/workflows/ci.yml/badge.svg)](https://github.com/qryuu/quillview/actions/workflows/ci.yml)
[![日本語](https://img.shields.io/badge/Language-%E6%97%A5%E6%9C%AC%E8%AA%9E-blue.svg)](#)
[![English](https://img.shields.io/badge/Language-English-lightgrey.svg)](./README.md)

</div>

**AI エージェント時代の軽量マルチOS ビューア＆簡易ライター（Antigravity・クラウド版 Meta Muse・ローカル LLM 対応）。**

コード生成や Git 運用を AI エージェントに任せる開発スタイルでは、Markdown や CSV の確認・ちょっとした手直しのために重量級 IDE を開くのは過剰に感じられます。**QuillView** は、軽快な 3 ペイン構成で Markdown・大容量 CSV・コードを閲覧／簡易編集でき、外部からのファイル更新をリアルタイムに自動リロード＆差分表示しながら、内蔵 **MCP（Model Context Protocol）サーバー** で AI と双方向連携できるオープンソースのデスクトップアプリです。

![QuillView — 3ペイン Markdown ビューア＆インラインレビュー](./docs/screenshots/hero-ja.png)

---

## ダウンロード

各 OS 向けのビルド済みパッケージは [GitHub Releases](https://github.com/qryuu/quillview/releases) からダウンロードできます：

- **Windows (`x64` / `arm64`)**: インストーラー（`*-setup.exe`）またはポータブル版（`*-portable.exe`）
- **macOS (Apple Silicon / `arm64`)**: `.dmg` または `.zip`
- **Linux (`x86_64` / `aarch64`)**: `.AppImage`、`.deb`（Debian/Ubuntu 系）、`.rpm`（Fedora/RHEL/Rocky/AlmaLinux 系）

> **未署名 OSS ビルドの初回起動について**:
> - **Windows**: SmartScreen が表示された場合は **「詳細情報 → 実行」** を選択してください。
> - **macOS**: Gatekeeper でブロックされた場合は `xattr -cr /Applications/QuillView.app` を実行してください。
> - **Linux**: AppImage は `chmod +x QuillView-*.AppImage` で実行権限を付与して起動してください。

---

## 主な機能紹介

### 1. リッチ Markdown ビューア ＆ 分割エディタ
- **閲覧／分割／編集のワンクリック切替**: 読みやすい閲覧モードから、左右分割でのライブ編集・ソース編集へ即座に切り替え可能。
- **GFM・数式・図表を標準サポート**: 表・タスクリスト・取り消し線、外部 CDN 不要のローカル **KaTeX** 数式（`$...$` / `$$...$$`）、サンドボックス化された **Mermaid** 図、ワークスペース内の相対画像（`quillview-asset://`）を安全に表示。
- **段落単位の選択＆指摘**: プレビュー上の段落をクリックして選択し、そのまま AI への修正指示をメモできます。

![Markdown 分割エディタ ＆ ライトテーマ](./docs/screenshots/markdown-split-light-ja.png)

### 2. 10,000 行高速 CSV グリッド ＆ 安心の文字コード処理
- **大規模データも軽快操作**: 仮想スクロールで `10,000` 行以上の CSV もサクサク表示。数値認識ソート、全体／列別フィルタ、自動スクロール付きの前後セル検索に対応。
- **Excel のような意図しない変換なし**: ソートやフィルタをかけた状態のままセルを直接編集・保存でき、先頭 `0` 落ちや勝手な日付変換が起きません。
- **UTF-8 / UTF-8 BOM / Shift_JIS (CP932) 対応**: 日本語 Shift_JIS ファイルを自動判定して文字化けなく表示。別エンコーディングでの再読込や変換にも対応し、Shift_JIS で表現できない文字がある場合は該当文字を明示して確認ダイアログを出します。

![10,000行仮想スクロール CSV グリッド ＆ 内蔵 MCP インスペクタ](./docs/screenshots/csv-and-mcp.png)

### 3. コードビューア・行編集 ＆ リアルタイム自動リロード
- **軽量シンタックスハイライト**: TypeScript / JavaScript / Python / JSON / HTML / CSS / Markdown / Shell / YAML に対応。`Shift+クリック` での行範囲選択、ダブルクリックでの行単位インライン編集が可能。
- **AI の編集を即座に反映**: ネイティブ `fs.watch` により、Antigravity 等の外部ツールがファイルを更新した瞬間に自動リロード。変更行のガター表示と **統合／左右分割 Diff オーバーレイ** で変更箇所を一目で確認できます。
- **未保存編集の保護**: 手元に未保存の編集がある状態で外部変更が起きた場合は上書きせず、「差分を表示」「再読み込み」「現在の編集を維持」から安全に選べます。

![リアルタイム自動リロード ＆ 差分（Diff）オーバーレイ](./docs/screenshots/code-diff.png)

### 4. AI とつながる 3 つのワークフロー

| 連携方法 | 向いている用途 | 主な特徴 |
|---|---|---|
| **ローカル MCP（Antigravity 等）** | ローカル開発でのリアルタイム協働 | 付属 stdio ブリッジ（`quillview-mcp`）で自動接続。開いているファイル・選択範囲・指摘コメントを AI が直接読み取り、AI が編集すると QuillView が自動で再描画＆差分表示します。 |
| **リモート MCP（クラウド版 Meta Muse）** | クラウド VM 上の AI との連携 | Bearer トークン認証（自動生成＆チャットに秘密を残さない 2 ステップ保管庫登録フロー）、**Tailscale Funnel / Cloudflare Tunnel** コマンド補助、ディスクを上書きしない安全な編集提案（`propose_file_edit`）、ローカルファイル不要のプレビュータブ表示（`open_preview_tab` ＋名前を付けて保存）に対応。 |
| **単発 AI アクション** | ちょっとした要約・文章整形・レビュー | インスペクタ内から `解説` / `レビュー` / `改善案` / `指摘を反映` / `カスタム指示` を即実行。**LM Studio / Ollama**（`127.0.0.1` / `localhost` 宛ては API キー不要・課金ゼロ）、**Google Gemini**、**OpenAI 互換 API**、オフライン `モック` に対応。 |

### 5. 日常使いの快適さ
- **3 ペイン構成**: 開閉できるエクスプローラー（リアルタイム絞り込み付き）、タブ式の中央ビューア、右ペインのインスペクタ（**レビュー / 差分 / AI 実行 / MCP**）。
- **許可外部フォルダ設定**: 設定画面で許可フォルダ（AI アーティファクト格納先など）を登録すると、パストラバーサル防止（`realpath` 検証）を保ったままワークスペース外のファイルも安全に開けます。
- **マルチランゲージ UI ＆ ネイティブメニュー**: **日本語・英語**を標準搭載（OS ロケール自動判定、UI とネイティブメニューバーを同時切替）。辞書ファイルを 1 つ追加するだけで他言語へ拡張可能です。
- **テーマ 3 択（システム／ライト／ダーク）**: OS のライト／ダーク設定へ自動追従（`システム`）でき、Mermaid 図やウィンドウ枠も連動します。

---

## MCP 連携のセットアップ

### ローカル AI エージェント（Antigravity 等）

MCP 設定に付属の stdio ブリッジ（`dist/electron/mcp-stdio.js`）を登録するだけで、起動中の QuillView（`127.0.0.1:39420`）を自動検出して接続します：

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

### クラウド版 Meta Muse（リモート MCP）

1. 右下の **「設定」** → **「MCP Bearer トークン」** の **「自動生成」** を押して保存します。
2. **Tailscale Funnel**（`tailscale funnel 39420`）または **Cloudflare Tunnel**（`cloudflared tunnel --url http://127.0.0.1:39420`）で HTTPS 公開します。
3. 右ペインの **「MCP」タブ** から 2 ステップで安全に登録します：
   - **「1. Muse 登録用プロンプトをコピー（トークンなし）」** を Meta Muse のチャットへ送信（秘密トークンはチャット履歴に残りません）。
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

## ソースからの実行（開発者向け）

**Node.js `22+`**（推奨 `24.x` LTS）および **npm `10+`** が必要です。

```bash
npm install
npm run typecheck
npm run build
npx electron . --workspace ./samples
```

自動テストは `npm test`（`test:unit` / `test:integration` / `test:e2e`）で実行できます。  
詳細なアーキテクチャ・配布パイプライン・コントリビューション方針については [`docs/DESIGN.md`](./docs/DESIGN.md)・[`CONTRIBUTING.md`](./CONTRIBUTING.md)・[`SECURITY.md`](./SECURITY.md) をご覧ください。

---

## ライセンス

[MIT License](./LICENSE) の下で公開されています。
