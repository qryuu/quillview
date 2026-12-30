# QuillView 技術設計書・OSS公開設計仕様 (`DESIGN.md`)

> **プロジェクト名**: QuillView — Antigravity 連携マルチOS対応コンパニオンビューア＆簡易エディタ  
> **対象OS**: Windows / macOS / Linux  
> **ライセンス**: MIT License  
> **設計原則**: Clean-Room 実装・外部スクリプト非依存・機密情報分離・OSS公開標準準拠

---

## 1. 概要・目的（R1〜R3 要件との対応）

**QuillView** は、Antigravity などの AI コーディングエージェントと並列で起動し、ワークスペース内の **コード・Markdown・CSV** をリアルタイムに閲覧・簡易編集・レビュー指示出しできる軽量ネイティブデスクトップアプリケーションです。

| 要件区分 | 要件概要 | 設計上の実現手段 |
|---|---|---|
| **R1. マルチOS・OSS設計** | Windows / macOS / Linux 動作、技術選定根拠、OSSリポジトリ構成・ライセンス・認証分離・配布パイプライン | Electron + TypeScript + React 19 + Vite、MITライセンス、`userData`/`.env` 分離、GitHub Actions + `electron-builder` 3OS自動ビルド |
| **R2. ビューア＆簡易ライター** | 外部変更検知・自動リロード・Diffハイライト、Markdown (GFM/Mermaid/KaTeX/画像)、CSV (1万行仮想スクロール/ソート/フィルタ/検索/直接編集/UTF-8・Shift_JIS切替)、コード (軽量ハイライト/行単位修正) | Clean-Room `src/core/` エンジン群 + `fs.watch` + SHA-256 自己書込抑止ステートマシン + 固定行高仮想スクロール |
| **R3. Antigravity・AI 双方向連携** | 内蔵 MCP サーバーによる状態共有・タブ操作、行/段落/セルへのインライン指摘と構造化プロンプト生成、単発 AI アクション | `127.0.0.1` ループバック HTTP JSON-RPC 2.0 MCP サーバー + `quillview-mcp` stdio ブリッジ + `mock`/`gemini`/`openai-compatible` アダプタ |

---

## 2. 技術スタック選定根拠（軽量性・ネイティブ動作・マルチOS対応）

### 2.1 スタック一覧と選定理由

| レイヤー | 選定技術 | 選定根拠（比較と採用理由） |
|---|---|---|
| **デスクトップランタイム** | **Electron (`^45.8.0`)** | 1) Windows / macOS / Linux すべてで単一 TypeScript コードベースからネイティブパッケージを生成可能。<br>2) **Node.js/npm のみでビルド・テストが完結**し、Tauri のような Rust/Cargo や C++ ネイティブツールチェーンを第三者ビルド要件として強制しない（OSS貢献障壁を低減）。<br>3) Main プロセス内で Node.js 標準の `fs.watch`、`http` ループバックサーバー、`TextDecoder`、暗号学的 SHA-256 ハッシュを**外部プロセス委譲なし**に完結できる。 |
| **言語** | **TypeScript (`^5.9.3`)** | Core ロジック (`src/core`)・IPC契約 (`src/shared`)・Main (`src/main`)・Renderer (`src/renderer`) で厳格な型 (`strict: true`) を共有し、単一メジャーラインの安定ツールチェーンを維持。 |
| **UI / ビルド** | **React 19 (`^19.3.1`) + Vite (`^8.4.0`)** | 3ペイン構成と状態同期を宣言的UIで疎結合に管理。Vite の `base: './'` 出力により、開発時 HMR と本番 `file://` 読込の両立が容易。 |
| **Markdown / 数式 / 図表** | `marked` + `dompurify` + `katex` + `mermaid` | GFM・TeX 数式・Mermaid 図表の事実上の標準ライブラリ。`katex` の CSS/フォントは npm パッケージからローカルバンドルし CDN 通信を排除。`DOMPurify` + Mermaid `securityLevel: 'strict'` により XSS を遮断。 |
| **アイコン** | `lucide-react` | Tree-shaking 対応の軽量ベクターアイコンセット。 |
| **テスト** | **Vitest (`^5.1.2`) + Playwright (`^1.66.1`)** | Pure TS / Node 統合テストは Vitest で高速実行し、実際の Electron ウィンドウを起動する GUI 回帰テストは Playwright `_electron.launch` で自動化。 |
| **パッケージング** | **electron-builder (`^26.18.0`)** | Windows (`nsis`, `portable`)、macOS (`dmg`, `zip`)、Linux (`AppImage`, `deb`) を単一 `electron-builder.yml` から生成可能。 |

### 2.2 Clean-Room および外部委譲禁止ポリシー

1. **Pure TypeScript Core (`src/core/`)**: 文字コード判定・Shift_JIS変換 (`encoding.ts`)、RFC 4180 CSV パーサ＆仮想窓計算 (`csv.ts`)、行単位 Diff (`diff.ts`)、多言語トークナイザ (`highlighter.ts`)、アノテーション構造化プロンプト生成 (`annotations.ts`)、単発 AI アクション (`aiAction.ts`) はすべて独自実装とし、既存 OSS コードのコピー＆ペーストを禁止する。
2. **外部プロセス呼び出しの禁止**: `child_process` による `python`, `git`, `ripgrep`, `nkf`, `pandoc` 等への委譲を一切行わず、すべて Node.js / Electron ランタイム内で完結させる。

---

## 3. 全体アーキテクチャとプロセス境界

```text
+-------------------------------------------------------------------+
| Antigravity / External MCP Client                                 |
|   └─ stdio <──> quillview-mcp (src/mcp-stdio.ts)                   |
+-------------------------------------------------------------------+
                         │ HTTP JSON-RPC 2.0 (127.0.0.1:<port>/mcp)
                         ▼
+-------------------------------------------------------------------+
| Electron Main Process (src/main/)                                 |
|  - mcpServer.ts   : Loopback HTTP MCP Server + mcp-endpoint.json  |
|  - appState.ts    : Authoritative tabs, selection, annotations    |
|  - fileService.ts : Workspace traversal guard, atomic read/write  |
|  - watcher.ts     : Native fs.watch + 120ms debounce + SHA-256    |
|  - settings.ts    : userData/settings.json + env override         |
|  - main.ts        : BrowserWindow (sandbox:true), quillview-asset  |
+-------------------------------------------------------------------+
                         │ contextBridge (window.quillView)
                         ▼
+-------------------------------------------------------------------+
| Sandboxed Renderer Process (src/renderer/)                        |
|  - SidebarTree / TabBar / ActionToolbar / StatusBar               |
|  - MarkdownPane (GFM + KaTeX + Mermaid + DOMPurify)               |
|  - CsvVirtualGrid (10k-row virtual scroll + index invariant)      |
|  - CodeLineEditor + DiffOverlay                                   |
|  - InspectorPanel (Review / Diff / AI Action / MCP Log)           |
+-------------------------------------------------------------------+
                         ▲
                         │ Pure TypeScript Imports (Zero DOM/Electron)
                         │
+-------------------------------------------------------------------+
| Clean-Room Core Engines (src/core/)                               |
|  types.ts | encoding.ts | csv.ts | diff.ts | highlighter.ts | ... |
+-------------------------------------------------------------------+
```

### セキュリティ境界
- **Renderer サンドボックス**: `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true` を強制し、`preload.ts` は型安全な `window.quillView` (`src/shared/ipc.ts`) のみを公開する。
- **ワークスペース境界ガード (`resolveSafeWorkspacePath`)**: `path.resolve` と `fs.realpathSync`（新規ファイル時は親ディレクトリの realpath）を用いて正規化し、シンボリックリンクを含め `workspaceRoot` 外へのパストラバーサルを拒否する。
- **ローカル画像プロトコル (`quillview-asset://`)**: `app.whenReady()` 前に `protocol.registerSchemesAsPrivileged` を登録。Markdown 内の相対パス画像は Renderer で `tab.relativePath` 基準にステートレス解決した上で `quillview-asset://local/<encodedRelativePath>` に書き換え、Main 側で安全画像拡張子（`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`）とワークスペース境界を検証して配信する。
- **CSP & サニタイズ**: `script-src 'self'` の厳格な CSP を適用し、Markdown 出力は `DOMPurify` の URI ホワイトリスト（`https?`, `quillview-asset:`, 安全なラスタ `data:image/*`）を通す。

---

## 4. UI/UX アーキテクチャ（3ペイン・コンパニオン構成）

1. **左サイドバー (`240px`, 折りたたみ可)**:
   - ワークスペースルート表示、`Open Folder` ボタン、ファイル種別アイコン付き階層ツリー（Markdown / CSV / Code）、クイックファイルフィルタ。
2. **中央ワークスペース (`flex: 1`)**:
   - **TabBar**: 開いているファイル一覧、未保存インジケータ (`●`)、文字コードバッジ (`UTF-8` / `UTF-8 BOM` / `Shift_JIS`)、閉じるボタン (`×`)。
   - **ActionToolbar**: 表示モード切替（Markdown: `View`/`Split`/`Edit`、CSV: `Grid`、Code: `Highlight`/`Edit`）、保存 (`Ctrl/Cmd+S`)、文字コード変換・再読込メニュー、Diff トグル、検索バー。
   - **外部変更通知バナー**:
     - Clean 状態からの自動リロード時: 情報バナー（*Auto-reloaded external change*）＋ `[View Diff]` / `[Dismiss]`
     - Dirty（未保存編集あり）状態の外部変更時: 競合警告バナー ＋ `[View Diff]` / `[Reload]` / `[Keep Buffer]`
   - **ファイル種別別ビューア／エディタ**:
     - `MarkdownPane`: 段落ごとに `data-paragraph-index` を付与し、クリックでレビュー対象段落を選択。相対画像・Mermaid・KaTeX をローカル完結で描画。
     - `CsvVirtualGrid`: 10,000行以上を滑らかに表示する仮想スクロールグリッド（詳細 §6）。
     - `CodeLineEditor` & `DiffOverlay`: 行番号付き軽量シンタックスハイライト、行範囲選択 (`Shift+Click`)、行編集、インライン Diff ガター (`+`/`-`) および Unified/Side-by-Side Diff オーバーレイ。
3. **右インスペクタ (`320px`, 折りたたみ可)** — 4タブ構成:
   - `Review`: 現在の選択対象（行範囲／段落／CSVセル）へのインライン指摘追加 (`fix` / `question` / `refactor` / `note`)、ステータス切替 (`open` / `resolved`)、**構造化プロンプト生成**（Markdown / JSON プレビュー＆コピー）。
   - `Diff`: 追加／削除行統計と変更ハンクへのジャンプ一覧。
   - `AI Action`: 単発 AI アクション（`Explain` / `Review` / `Improve` / `Fix Annotations` / `Custom`）実行、提案 Diff プレビュー、`Apply to Buffer` 反映。
   - `MCP`: ループバック MCP サーバー稼働状態 (`127.0.0.1:<port>`)、クライアント設定 JSON コピー、直近の MCP ツール呼び出しログ。
4. **StatusBar (`26px`)**: ワークスペースパス、現在選択位置（行番号／セル座標）、文字コード、改行コード (`LF`/`CRLF`)、MCP ポート状態、Dark/Light テーマ切替、設定モーダル (`SettingsModal`)。

---

## 5. ファイル監視・自己書込抑止・自動リロード／Diff 状態遷移

外部（AIエージェントや別エディタ）によるファイル変更と、ユーザー自身の保存操作を正確に区別するため、`SHA-256` バイトハッシュと時間窓を用いる。

### 5.1 自己書込抑止 (`watcher.ts`)
1. `fileService.saveFile` は書込バイト列の `SHA-256` ハッシュを算出し、書込直前に `watcher.markSelfWrite(canonicalPath, hash, 1500)` を登録する。
2. `fs.watch` イベントは `120ms` デバウンス後に対象ファイルを読み込み、実バイトの `SHA-256` を再計算する。
3. 登録済み自己書込ハッシュ（有効期限内）または既存の `tab.diskHash` と一致する場合はイベントを破棄し、不要な通知や自己競合を防止する。

### 5.2 外部変更ステートマシン (`appState.ts`)

| 発生時のタブ状態 | 状態遷移とバッファ処理 | Renderer 通知・UI 挙動 |
|---|---|---|
| **`!tab.dirty`（未保存編集なし）** | `previousDiskContent = tab.diskContent`<br>`diskContent = newContent`<br>`content = newContent`<br>`diskHash = newHash`<br>`externallyModified = false` | `onFileExternalChange({ autoReloaded: true, ... })` を発行。UI は自動リロードしつつ `previousDiskContent -> diskContent` の Diff ハイライトを自動表示。 |
| **`tab.dirty`（未保存編集あり）** | `content` と `dirty = true` を**保持**<br>`diskContent = newContent`<br>`diskHash = newHash`<br>`externallyModified = true` | `onFileExternalChange({ autoReloaded: false, ... })` を発行。UI は競合バナーを表示し、ユーザーが `[View Diff]` / `[Reload]` / `[Keep Buffer]` を選択可能。 |

また MCP の `open_file_tab` により既に開いているタブへフォーカス・選択範囲移動を行う場合も、Main および Renderer 双方で `dirty === true` の編集中バッファ (`content`) を上書きしないよう保護する。

---

## 6. Clean-Room 文字コードエンジン & 10,000行 CSV 設計

### 6.1 UTF-8 / UTF-8 BOM / Shift_JIS エンジン (`src/core/encoding.ts`)
- **文字コード自動判定 (`detectEncoding`)**:
  1. 先頭 3 バイトが `0xEF 0xBB 0xBF` なら `utf-8-bom` (`certain`)。
  2. 全バイトが `< 0x80`（純 ASCII）なら `utf-8` (`high`)。
  3. `new TextDecoder('utf-8', { fatal: true })` が成功すれば `utf-8` (`high`)。
  4. `new TextDecoder('shift_jis', { fatal: true })` の検証と CP932 2バイト文字領域（`0x81..0x9F`, `0xE0..0xFC`）および半角カナ（`0xA1..0xDF`）の妥当性スコアで `shift_jis` を判定。
- **Shift_JIS エンコード（逆引きテーブル動的構築）**:
  - 外部変換テーブルを持たず、ランタイム初期化時に Node/V8 標準の `new TextDecoder('shift_jis', { fatal: true })` を用いて単一バイト (`0x00..0xFF`) および CP932 2バイト範囲 (`0x81..0x9F, 0xE0..0xFC` × `0x40..0x7E, 0x80..0xFC`) を走査し、`Map<string, Uint8Array>` をメモリ内に一度だけ構築する（約 14ms）。
  - ASCII の `\` (`0x5C`)・`~` (`0x7E`) を保持し、重複候補がある場合は標準 JIS 領域 (`0x81..0x84`) をベンダ拡張領域より優先する。
  - 表現不能文字（絵文字、`€` 等）を検出した場合、`strict: true` なら例外、非厳格保存時は `?` (`0x3F`) に置換しつつ `unmappable` 一覧と `lossy: true` を返し、UI で保存確認ダイアログを提示する。
- **手動エンコーディング再解釈 (`reloadWithEncoding`) と変換 (`convertTabEncoding`)**:
  - 文字化け修復のための「ディスク生バイト列を指定エンコーディングで読み直し (`reloadWithEncoding`)」と、保存形式変換のための「ターゲットエンコーディング互換性検査 (`convertTabEncoding`)」を明確に分離する。

### 6.2 10,000行仮想スクロール CSV とインデックス不変性 (`src/core/csv.ts`)
- **RFC 4180 ステートマシンパーサ**: 引用符内の改行・カンマ、`""` エスケープ、末尾空セル、列数不揃い行の正規化に対応。
- **行インデックス不変性 (`CsvRow.index`)**: パース時に各データ行へ 0 始まりの元行番号 `index`（ヘッダ除外）を付与する。ソート（数値認識比較＋`row.index` 安定タイブレーク）・グローバルフィルタ・列フィルタ適用後も、表示順配列 `visibleIndices` が元の `CsvRow.index` を保持する。
- **セル編集の安全性**: `updateCsvCell(table, rowIndex, colIndex, value)` は表示順ではなく `CsvRow.index` を指定して更新するため、ソート中やフィルタ中にセルを直接編集しても他行を誤更新しない。
- **仮想スクロールと検索ナビゲーション**: 固定行高 (`rowHeight = 30px`, `overscan = 12`) により描画 DOM 数を一定に保つ。グローバル検索の `Prev` / `Next` 操作時は一致要素の `visiblePos * rowHeight` へ仮想スクロールコンテナを自動スクロールする。

---

## 7. 内蔵 MCP サーバー & Antigravity 双方向連携（R3）

### 7.1 トランスポートとディスカバリ
- **Loopback HTTP Server (`src/main/mcpServer.ts`)**: `127.0.0.1:<port>`（既定 `39420`、競合時はエフェメラル `0` フォールバック、`QUILLVIEW_MCP_PORT` / `--mcp-port` 上書き可）で待機し、`POST /mcp` (JSON-RPC 2.0) と `GET /health` を提供。
- **ディスカバリファイル**: 起動時に `<userData>/mcp-endpoint.json`（`{ pid, host, port, endpointUrl, workspaceRoot, startedAt }`）を書き出し、終了時に削除する。
- **Stdio ブリッジ (`src/mcp-stdio.ts`, bin: `quillview-mcp`)**: `stdin` の改行区切り JSON-RPC を受け取り、`--url` / `QUILLVIEW_MCP_URL` / `mcp-endpoint.json` 経由で稼働中アプリへ転送する。アプリ未起動・PID 死亡・`ECONNREFUSED` 時はクラッシュせず標準 JSON-RPC 2.0 エラー (`-32000`) を返す。

### 7.2 プロトコル準拠と提供ツール／リソース
- `initialize`: クライアント要求 `protocolVersion`（`2024-11-05`, `2025-03-26` 対応）をネゴシエーション。
- `tools/list` / `tools/call`: 標準 `CallToolResult` (`{ content: [{ type: 'text', text }], isError }`) を返却。
  - `get_open_files`: 開いているタブ一覧、アクティブタブ、エンコーディング、dirty/conflict 状態。
  - `get_active_context`: アクティブタブ、現在選択範囲 (`SelectionState`)、コメント一覧、任意で本文。
  - `get_comments`: ファイルパスやステータス (`open` / `resolved`) でのコメント絞り込み取得。
  - `add_comment`: ワークスペース境界検証の上、コード行範囲・Markdown段落・CSVセル（ヘッダ名自動補完）へ AI コメントを登録し、Renderer へ即時同期 (`onStateSyncedFromMcp`)。
  - `open_file_tab`: 指定ファイルを開き（既存タブなら未保存バッファを保持したまま）フォーカス＆行／セル選択を同期。
- `resources/list` / `resources/read`: 開いているタブを `quillview://tab/<relativePath>` リソースとして公開。

### 7.3 インライン指摘と単発 AI アクション (`annotations.ts` / `aiAction.ts`)
- **構造化プロンプト生成**: `generateStructuredPrompt` により、アクティブタブ・選択範囲・未解決インライン指摘（行番号／段落／CSV列名・行番号）を Markdown 指示文または JSON へ整形し、コピー／外部送信できる。
- **AI プロバイダ分離**: `AppSettings.aiProvider` により `mock`（オフライン決定論的動作・検証用）・`gemini`・`openai-compatible` を切り替え可能。外部プロバイダは `QUILLVIEW_AI_API_KEY` または `userData/settings.json` のキーを使用し、リポジトリ内には一切保持しない。

---

## 8. OSS リポジトリ構成・ライセンス・設定分離・配布パイプライン

### 8.1 OSS リポジトリ構成と公開方針
- **MIT ライセンス (`LICENSE`)**: 個人・商用・研究用途を問わずフォーク、改変、再配布が容易で、他 OSS プロジェクトや企業内ツールチェーンへの組み込み障壁が最も低い MIT を採用。
- **ドキュメント整備**: `README.md`（概要・導入・MCP 接続例・テスト・ビルド）、`CONTRIBUTING.md`（Clean-Room 規約・テスト必須チェックリスト）、`SECURITY.md`（脆弱性報告手順・サンドボックス設計）をルート直下に配置。
- **サンプル一式 (`samples/`)**: 第三者がクローン直後に Markdown（GFM/Mermaid/KaTeX/相対SVG画像）・UTF-8/Shift_JIS/1万行 CSV・TypeScript/Python コードを検証できるよう同梱。

### 8.2 設定・認証情報の分離
- リポジトリには秘密情報を持たず、`.env.example` に設定可能環境変数のみを文書化（`.env` は `.gitignore` 対象）。
- ユーザー設定（テーマ、MCP ポート、AI プロバイダ設定、API キー）は Electron 標準の `app.getPath('userData')/settings.json` に保存し、環境変数（`QUILLVIEW_AI_*`, `QUILLVIEW_MCP_PORT`）で上書き可能とする。
- ハードコードされた個人環境パス（`C:\Users\...`, `/Users/...`）はソース・テスト・サンプル・設定すべてから排除する。

### 8.3 マルチOS ビルド・CI/CD 配布パイプライン
- **CI (`.github/workflows/ci.yml`)**: `ubuntu-latest`, `windows-latest`, `macos-latest` の 3OS マトリクスで以下を実行する。
  1. `npm ci`
  2. `npm run typecheck` (`tsc --noEmit` + `tsc -p tsconfig.node.json --noEmit`)
  3. `npm run build` (`dist/electron/` + `dist/renderer/`)
  4. `npm run test:unit` & `npm run test:integration`
  5. `npm run test:e2e`（Linux は `xvfb-run -a npm run test:e2e`）
  6. `npm run pack:dir` によるパッケージング検証
- **リリース・デプロイパイプライン (`.github/workflows/release.yml`)**:
  - バージョンタグ（`v*.*.*`）の push または手動実行（`workflow_dispatch`）をトリガーに、3 ステージ構成で配布パッケージを自動生成する。
    1. **`verify`**: タグ名と `package.json` の `version` 一致検証、型チェック、ビルド、単体・結合テストを実行。
    2. **`build`（3 OS 並列）**: `windows-latest`（`dist:win`）・`macos-latest`（`dist:mac`）・`ubuntu-latest`（`dist:linux`）で各 OS 向け配布物を生成。
    3. **`publish`**: 全 OS の配布物を集約し、`SHA256SUMS.txt` を自動生成して **GitHub Draft Release** として作成（メンテナーが確認後に Publish）。
  - コード署名は段階導入とし、フェーズ 1 は未署名ビルド（`CSC_IDENTITY_AUTO_DISCOVERY=false`）＋ `SHA256SUMS.txt` 検証＋初回起動手順案内、将来は GitHub Secrets に証明書を設定して署名・公証へ移行可能な設計とする。
- **配布ターゲット (`electron-builder.yml`)**:
  - **Windows (`x64` / `arm64`)**: `*-win-*-setup.exe`（NSIS インストーラ） / `*-win-*-portable.exe`（Portable 実行ファイル）
  - **macOS (`arm64`)**: `*-mac-arm64.dmg` / `*-mac-arm64.zip`
  - **Linux (`x64` / `aarch64`)**: `*.AppImage` / `*.deb`（Debian・Ubuntu 系） / `*.rpm`（Fedora・RHEL・Rocky・AlmaLinux 系）
