# QuillView

<div align="right">

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![CI](https://github.com/qryuu/quillview/actions/workflows/ci.yml/badge.svg)](https://github.com/qryuu/quillview/actions/workflows/ci.yml)
[![English](https://img.shields.io/badge/Language-English-blue.svg)](#)
[![日本語](https://img.shields.io/badge/Language-%E6%97%A5%E6%9C%AC%E8%AA%9E-lightgrey.svg)](./README_JA.md)

</div>

**Cross-Platform Companion Viewer & Lightweight Editor for Code, Markdown, and CSV — with an Embedded MCP Bridge for Antigravity & Cloud Meta Muse.**

QuillView is an open-source, lightweight native desktop application built with Electron, React, and TypeScript. Designed as a companion workbench alongside AI coding agents (such as Antigravity and Cloud Meta Muse), QuillView lets you inspect rich Markdown, edit 10,000-row Shift_JIS/UTF-8 CSV tables, review code with instant diff highlighting, capture inline annotations as structured prompts, and collaborate bidirectionally via a built-in Model Context Protocol (MCP) server.

---

## Key Features

- **Markdown Viewer & Split Editor**
  - GitHub Flavored Markdown (GFM tables, task lists, strikethrough) via `marked` + strict `DOMPurify` sanitization.
  - Local `KaTeX` TeX math rendering (`$...$` and `$$...$$`) with zero CDN dependency.
  - Sandboxed `Mermaid` diagram rendering (`securityLevel: 'strict'`).
  - Workspace-scoped local image rendering via custom `quillview-asset://` protocol.
  - Paragraph-level click selection for targeted review comments.
- **10,000-Row Virtualized CSV Grid & Encoding Engine**
  - Clean-room RFC 4180 parser & serializer supporting quoted fields, embedded newlines, and ragged-row normalization.
  - Fixed-height virtual scrolling (`10,000+` rows at smooth frame rates).
  - Numeric-aware column sorting, global & per-column filtering, and `Prev`/`Next` search match navigation with automatic scroll-to-match.
  - Direct inline cell editing anchored to the invariant original `CsvRow.index` (safe while sorted or filtered).
  - Clean-room `UTF-8` / `UTF-8 BOM` / `Shift_JIS (CP932)` detection, re-decoding, and conversion with explicit unmappable-character lossy-save warnings.
- **Code Viewer, Line Editor & Diff Overlay**
  - Clean-room multi-language tokenizer (`TypeScript`, `JavaScript`, `Python`, `JSON`, `HTML`, `CSS`, `Markdown`, `Shell`, `YAML`).
  - Line-range selection, inline editing, and unified/side-by-side line diff overlay (`+added` / `-removed`).
- **Real-Time File Watcher & Auto-Reload**
  - Native `fs.watch` monitoring with debounce and SHA-256 self-write suppression.
  - Automatic reload + diff highlight when external tools (like AI agents) modify clean tabs; non-destructive conflict banner (`View Diff` / `Reload` / `Keep Buffer`) when unsaved edits exist.
- **Embedded MCP Server (Antigravity & Cloud Meta Muse)**
  - Loopback (`127.0.0.1`) HTTP JSON-RPC 2.0 MCP server (`POST /mcp`, `OPTIONS /mcp`, `GET /health`) plus a standalone `quillview-mcp` stdio bridge.
  - **Local Antigravity bridge**: zero-config discovery via `mcp-endpoint.json`, sharing live open files, active selection, and inline annotations.
  - **Cloud Meta Muse remote MCP**: optional Bearer token authentication (with one-click generator & secure 2-step vault setup flow), MCP tool annotations (`readOnlyHint` / `destructiveHint`), Tailscale Funnel & Cloudflare Tunnel command helper, safe unsaved-buffer edits (`propose_file_edit`), and in-memory preview tabs (`open_preview_tab` + Save As).
  - **Allowed External Roots**: optionally allow read/open of external directories (such as AI artifact folders) while preserving strict `realpath` traversal protection.
- **Inline Annotations & Single-Shot AI Actions**
  - Attach `fix` / `question` / `refactor` / `note` annotations to code lines, Markdown paragraphs, or CSV cells and export structured Markdown/JSON prompts.
  - Built-in single-shot AI Action runner supporting offline `mock`, `gemini`, and `openai-compatible` providers (including local LLMs such as LM Studio or Ollama on `127.0.0.1`/`localhost` without requiring an API key).
- **Multi-Language UI & System-Aware Themes**
  - Extensible i18n architecture (`src/shared/i18n/`) with English and Japanese built in, live native menu + UI switching, and OS locale auto-detection.
  - `System`, `Light`, and `Dark` themes synced with OS color scheme and Electron `nativeTheme`.

---

## Architecture Summary

QuillView separates pure domain logic, shared contracts/i18n, OS/MCP orchestration, and UI rendering into strict layers:

```text
src/core/         Pure TypeScript clean-room engines (encoding, csv, diff, highlighter, annotations, aiAction)
src/shared/       Typed IPC channels, preload contract, and extensible i18n catalogs (en / ja)
src/main/         Electron Main process, localized native menu, sandboxed BrowserWindow, fs.watch, workspace/root guard, HTTP MCP server
src/mcp-stdio.ts  Standalone stdio-to-HTTP MCP bridge for Antigravity / local MCP clients
src/renderer/     React 19 + Vite UI (3-pane layout, virtual CSV grid, Markdown/Mermaid/KaTeX, Inspector)
```

For full technical specifications, state diagrams, and OSS design rationale, see [`docs/DESIGN.md`](./docs/DESIGN.md).

---

## Quick Start

### Prerequisites

- **Node.js** `22+` (recommended `24.x` LTS; Node.js 20 is EoL)
- **npm** `10+`

No Rust, Go, or Python toolchain is required.

### Install, Build & Launch

```bash
# 1. Install dependencies
npm install

# 2. Typecheck & build Main + Renderer
npm run typecheck
npm run build

# 3. Launch QuillView (optionally opening the included samples folder)
npx electron . --workspace ./samples
```

### Run Automated Tests

```bash
# Unit tests (core clean-room engines & i18n)
npm run test:unit

# Integration tests (file service, watcher, MCP JSON-RPC server & auth)
npm run test:integration

# End-to-End GUI tests (Electron via Playwright)
npm run test:e2e

# Run the entire suite
npm test
```

> **Linux headless CI note**: Run E2E tests under `xvfb-run -a npm run test:e2e`.

---

## MCP Bridge Setup

### 1. Local AI Agents (Antigravity, etc.)

When QuillView launches, it starts a loopback MCP server on `127.0.0.1:39420` (configurable via `QUILLVIEW_MCP_PORT`, `--mcp-port`, or Settings) and writes a discovery file `mcp-endpoint.json` inside Electron `userData`.

Register the included stdio bridge (`dist/electron/mcp-stdio.js`) in your MCP client config:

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

### 2. Cloud Meta Muse (Remote MCP via Tailscale Funnel / Cloudflare Tunnel)

1. Open **Settings** → click **Generate** next to **MCP Bearer Token**, and save.
2. Expose the local MCP port over HTTPS (e.g. `tailscale funnel 39420` or `cloudflared tunnel --url http://127.0.0.1:39420`).
3. In the right **MCP** inspector tab:
   - Click **1. Copy Muse Setup Prompt (No Token)** and send it to Meta Muse (keeps secrets out of chat history).
   - When Meta Muse opens its secure secret vault form, click **2. Copy Token Only (For Secret Vault)** and paste it there.

### Available MCP Tools & Resources

| Capability | Name | Description |
|---|---|---|
| Tool (Read) | `get_open_files` | List open tabs, active tab ID, encoding, and dirty/conflict flags |
| Tool (Read) | `get_active_context` | Return active tab metadata, current selection, comments, and optional content |
| Tool (Read) | `get_comments` | Query annotations filtered by `filePath` or `status` (`open` / `resolved`) |
| Tool (Write) | `add_comment` | Attach an annotation (`line-range`, `md-paragraph`, or `csv-cell`) from an AI agent |
| Tool (Write) | `open_file_tab` | Open or focus a workspace (or allowed external root) file and highlight target lines/cells |
| Tool (Write) | `propose_file_edit` | Update an unsaved editor buffer without writing to disk so the user can review Diff & save |
| Tool (Write) | `open_preview_tab` | Open or update an in-memory Markdown/CSV/Code preview tab without requiring a local file |
| Resource | `quillview://tab/<relativePath>` | Read live buffer content of any open tab |

---

## Configuration & Environment

Copy `.env.example` to `.env` when enabling optional external AI providers or custom settings:

- `QUILLVIEW_WORKSPACE` — Optional initial workspace directory
- `QUILLVIEW_LOCALE` — UI language override: `auto` (default) | `en` | `ja`
- `QUILLVIEW_MCP_PORT` — Preferred loopback MCP port (default `39420`, `0` for ephemeral)
- `QUILLVIEW_MCP_AUTH_TOKEN` — Optional Bearer token for remote MCP clients
- `QUILLVIEW_MCP_PUBLIC_URL` — Optional public HTTPS tunnel endpoint URL
- `QUILLVIEW_MCP_ALLOWED_ROOTS` — Optional semicolon-separated external directories allowed for `open_file_tab`
- `QUILLVIEW_AI_PROVIDER` — `mock` (default offline mode) | `gemini` | `openai-compatible`
- `QUILLVIEW_AI_MODEL` — Model name for external or local LLM providers
- `QUILLVIEW_AI_BASE_URL` — Custom base URL (e.g. `http://127.0.0.1:1234/v1` for LM Studio; API key optional on loopback)
- `QUILLVIEW_AI_API_KEY` — API key (never committed to git; persisted locally only in Electron `userData`)

---

## Multi-OS Build & Distribution

QuillView uses `electron-builder` (`electron-builder.yml`) for cross-platform packaging:

```bash
# Produce an unpacked directory bundle for quick local verification
npm run pack:dir

# Build distributable packages for the current OS
npm run dist:win    # Windows (x64 / arm64): *-setup.exe & *-portable.exe
npm run dist:mac    # macOS (arm64):         *-mac-arm64.dmg & *-mac-arm64.zip
npm run dist:linux  # Linux (x64 / aarch64): *.AppImage, *.deb & *.rpm
```

### Automated Release Pipeline (GitHub Actions)

- **Continuous Integration (`.github/workflows/ci.yml`)**: runs typecheck, build, unit/integration/E2E tests, and `pack:dir` across `ubuntu-latest`, `windows-latest`, and `macos-latest` on every PR and push to `main`.
- **Automated Releases (`.github/workflows/release.yml`)**: triggered by pushing a version tag (`v*.*.*`):
  ```bash
  # Example: bump version in package.json, commit, tag, and push
  npm version 0.1.0 --no-git-tag-version
  git add package.json package-lock.json
  git commit -m "chore: release v0.1.0"
  git tag v0.1.0
  git push origin main --tags
  ```
  The workflow verifies that the tag matches `package.json`, runs tests, builds Windows/macOS/Linux packages in parallel, generates `SHA256SUMS.txt`, and creates a **Draft GitHub Release** for final review before publishing.

> **Unsigned OSS Builds Note**: Initial releases are built unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`) with `SHA256SUMS.txt` integrity hashes. On Windows SmartScreen choose **More info → Run anyway**; on macOS Gatekeeper run `xattr -cr /Applications/QuillView.app`.

---

## Security & Contributing

- Security model and vulnerability reporting: [`SECURITY.md`](./SECURITY.md)
- Contributor workflow and clean-room policy: [`CONTRIBUTING.md`](./CONTRIBUTING.md)

---

## License

Released under the [MIT License](./LICENSE).
