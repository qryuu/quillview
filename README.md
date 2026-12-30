# QuillView

<div align="right">

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![CI](https://github.com/qryuu/quillview/actions/workflows/ci.yml/badge.svg)](https://github.com/qryuu/quillview/actions/workflows/ci.yml)
[![English](https://img.shields.io/badge/Language-English-blue.svg)](#)
[![日本語](https://img.shields.io/badge/Language-%E6%97%A5%E6%9C%AC%E8%AA%9E-lightgrey.svg)](./README_JA.md)

</div>

**A lightweight, cross-platform companion viewer & editor for Markdown, CSV, and Code — built for the AI-agent era (Antigravity, Cloud Meta Muse & Local LLMs).**

When AI agents write most of your code and manage Git for you, opening a heavyweight IDE just to inspect Markdown, check CSV tables, or make quick tweaks feels excessive. **QuillView** is a fast, distraction-free 3-pane desktop workbench that watches files in real time, renders rich documents cleanly, and connects bidirectionally with AI agents via an embedded **Model Context Protocol (MCP)** server.

![QuillView — 3-Pane Markdown Viewer & Inline Review](./docs/screenshots/hero-en.png)

---

## Download

Pre-built binaries are available on the [GitHub Releases](https://github.com/qryuu/quillview/releases) page:

- **Windows (`x64` / `arm64`)**: Installer (`*-setup.exe`) or Portable (`*-portable.exe`)
- **macOS (Apple Silicon / `arm64`)**: `.dmg` or `.zip`
- **Linux (`x86_64` / `aarch64`)**: `.AppImage`, `.deb` (Debian/Ubuntu), or `.rpm` (Fedora/RHEL/Rocky/AlmaLinux)

> **First launch (unsigned OSS build)**:
> - **Windows**: If SmartScreen appears, click **More info → Run anyway**.
> - **macOS**: If Gatekeeper blocks first launch, run `xattr -cr /Applications/QuillView.app`.
> - **Linux**: For AppImage, run `chmod +x QuillView-*.AppImage` before executing.

---

## Feature Tour

### 1. Rich Markdown Viewer & Split Editor
- **View / Split / Edit modes**: Switch between clean reading, side-by-side editing, and full-source editing with one click.
- **GFM, Math & Diagrams built in**: Renders GitHub Flavored Markdown tables, task lists, strikethrough, local **KaTeX** math (`$...$` / `$$...$$`, zero CDN), **Mermaid** diagrams (`securityLevel: 'strict'`), and workspace-relative images safely via `quillview-asset://`.
- **Paragraph-level review**: Click any paragraph to select it and attach targeted instructions for your AI agent.

![Markdown Split Editor & Light Theme](./docs/screenshots/markdown-split-light-en.png)

### 2. High-Speed 10,000-Row CSV Grid & Safe Encoding Handling
- **Built for real-world data**: Smooth virtual scrolling for `10,000+` rows with numeric-aware sorting, global & per-column filters, and `Prev`/`Next` cell search that auto-scrolls directly to matches.
- **Direct cell editing without Excel surprises**: Edit any cell in place without unwanted date auto-formatting or leading-zero stripping—even while sorted or filtered.
- **UTF-8 / UTF-8 BOM / Shift_JIS (CP932) support**: Auto-detects Japanese Shift_JIS files, lets you re-read with another encoding, and warns you explicitly before any lossy conversion (showing exact unmappable characters).

![10,000-Row Virtual CSV Grid & Embedded MCP Inspector](./docs/screenshots/csv-and-mcp.png)

### 3. Lightweight Code Viewer, Line Editor & Real-Time Auto-Reload
- **Clean syntax highlighting**: Supports TypeScript, JavaScript, Python, JSON, HTML, CSS, Markdown, Shell, and YAML with line-range selection (`Shift+Click`) and double-click inline line editing.
- **Instant sync with AI edits**: Built-in `fs.watch` automatically reloads files the moment an AI agent edits them on disk and highlights every changed line in the gutter and **Unified / Split Diff** overlay.
- **Non-destructive conflict protection**: If you have unsaved edits when a file changes externally, QuillView never overwrites your work—instead it shows a banner to **View Diff**, **Reload**, or **Keep Buffer**.

![Real-Time Auto-Reload & Diff Overlay](./docs/screenshots/code-diff.png)

### 4. Three Ways to Collaborate with AI

| Workflow | Best For | Key Capabilities |
|---|---|---|
| **Local MCP (Antigravity, etc.)** | Live local coding & editing | Zero-config stdio bridge (`quillview-mcp`). Agents read your active file, selected lines/paragraphs/cells, and review comments, or open files directly in QuillView. |
| **Remote MCP (Cloud Meta Muse)** | Cloud agents & remote workflows | Optional Bearer token auth (with auto-generator & 2-step secret-vault setup), **Tailscale Funnel / Cloudflare Tunnel** command helper, safe unsaved-buffer edit proposals (`propose_file_edit`), and in-memory preview tabs (`open_preview_tab` + Save As). |
| **Single-Shot AI Actions** | Quick inline rewrites & summaries | Runs `Explain`, `Review`, `Improve`, `Fix Annotations`, or `Custom` prompts directly inside the Inspector using **LM Studio / Ollama** (no API key required on `127.0.0.1`/`localhost`), **Google Gemini**, **OpenAI-compatible APIs**, or offline `Mock` mode. |

### 5. Designed for Daily Comfort
- **3-Pane Companion Layout**: Collapsible Explorer sidebar (with instant filename filter), tabbed central viewer/editor, and right-hand Inspector (**Review / Diff / AI Action / MCP**).
- **Allowed External Folders**: Safely view files outside your workspace (such as AI artifact folders) by listing approved directories in Settings, while keeping strict `realpath` path-traversal protection.
- **Multi-Language UI & Native Menus**: Built-in **English** and **Japanese** with OS locale auto-detection, live language switching across both the UI and native OS menu bar, and an extensible catalog (`src/shared/i18n/`) for adding more languages.
- **System / Light / Dark Themes**: Automatically follows your OS color scheme (`System`) or switches manually between `Light` and `Dark` (including Mermaid diagrams and native window chrome).

---

## Connecting AI Agents via MCP

### Local Agents (Antigravity, etc.)

Register the included stdio bridge (`dist/electron/mcp-stdio.js`) in your MCP configuration—QuillView automatically publishes its active loopback port (`127.0.0.1:39420`) via `mcp-endpoint.json`:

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

### Cloud Meta Muse (Remote MCP)

1. Open **Settings** → click **Generate** next to **MCP Bearer Token**, and save.
2. Expose your local port over HTTPS using **Tailscale Funnel** (`tailscale funnel 39420`) or **Cloudflare Tunnel** (`cloudflared tunnel --url http://127.0.0.1:39420`).
3. In the right **MCP** tab:
   - Click **1. Copy Muse Setup Prompt (No Token)** and send it to Meta Muse (no secrets enter chat history).
   - When Meta Muse opens its secure secret vault form, click **2. Copy Token Only (For Secret Vault)** and paste it there.

### Available MCP Tools & Resources

| Capability | Name | Description |
|---|---|---|
| Tool (Read) | `get_open_files` | List open tabs, active tab ID, encoding, and dirty/conflict flags |
| Tool (Read) | `get_active_context` | Return active tab metadata, current selection, comments, and optional content |
| Tool (Read) | `get_comments` | Query annotations filtered by `filePath` or `status` (`open` / `resolved`) |
| Tool (Write) | `add_comment` | Attach a review comment (`line-range`, `md-paragraph`, or `csv-cell`) |
| Tool (Write) | `open_file_tab` | Open or focus a workspace (or allowed external) file and jump to lines/cells |
| Tool (Write) | `propose_file_edit` | Update an unsaved buffer without touching disk so you can inspect Diff & save |
| Tool (Write) | `open_preview_tab` | Display or update an in-memory Markdown/CSV/Code preview tab (with Save As) |
| Resource | `quillview://tab/<relativePath>` | Read live buffer content of any open tab |

---

## Running from Source

Requires **Node.js `22+`** (recommended `24.x` LTS) and **npm `10+`**.

```bash
npm install
npm run typecheck
npm run build
npx electron . --workspace ./samples
```

Run automated tests with `npm test` (`test:unit`, `test:integration`, `test:e2e`).  
For full architecture details, packaging configuration, and contributor guidelines, see [`docs/DESIGN.md`](./docs/DESIGN.md), [`CONTRIBUTING.md`](./CONTRIBUTING.md), and [`SECURITY.md`](./SECURITY.md).

---

## License

Released under the [MIT License](./LICENSE).
