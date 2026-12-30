# QuillView Showcase — Antigravity Companion Viewer & Lightweight Editor

**QuillView** は、Windows / macOS / Linux で動作する軽量・高速なネイティブコンパニオンビューア＆簡易ライターです。  
Antigravity や各種 AI エージェントと **内蔵 MCP サーバー** で双方向連携しながら、Markdown・CSV・ソースコードの閲覧・簡易編集・Diff 確認・インラインレビューをシームレスに行えます。

> **Design Principle**: Zero external script delegation, clean-room TypeScript core engines, and sandboxed local workspace access.

---

## 1. アーキテクチャ概要

![QuillView Architecture](./assets/companion-diagram.svg)

---

## 2. Supported File Formats & Capabilities

| Format | Key Features | Encoding / Engine | Status |
|---|---|---|---|
| **Markdown** | GFM Tables, Task Lists, Mermaid, KaTeX, Local Images | `marked` + `DOMPurify` + `katex` + `mermaid` | Ready |
| **CSV** | 10,000+ row Virtual Scroll, Sort, Filter, Search, Cell Edit | Clean-room RFC 4180 + UTF-8 / Shift_JIS | Ready |
| **Source Code** | Lightweight Syntax Highlight, Line Selection, Inline Diff | Clean-room Tokenizer + Myers Line Diff | Ready |
| **MCP Bridge** | `get_open_files`, `get_active_context`, `add_comment`, `open_file_tab` | Loopback HTTP JSON-RPC 2.0 + stdio bridge | Ready |

---

## 3. Release Checklist (GFM Task Lists & Formatting)

- [x] Implement clean-room UTF-8 / UTF-8 BOM / Shift_JIS (CP932) codec
- [x] Support 10,000-row virtualized CSV grid with search & inline editing
- [x] Render GFM, Mermaid diagrams, and local KaTeX math without CDN
- [x] Replace ~~legacy manual copy-paste prompt workflow~~ with structured inline annotations
- [ ] Publish multi-OS release artifacts (Windows NSIS, macOS DMG, Linux AppImage)

---

## 4. Mathematical Expressions (KaTeX)

Inline math works directly inside sentences: Einstein's mass-energy equivalence $E = mc^2$, and target frame budget $\Delta t \le 16.6\text{ ms}$.

Block math renders cleanly as a centered equation:

$$
\text{DiffScore}(A, B) = \frac{\sum_{i=1}^{n} \mathbb{I}(a_i \neq b_i)}{\max(|A|, |B|, 1)} \times 100\%
$$

---

## 5. Companion Sync Workflow (Mermaid)

```mermaid
flowchart LR
  A[User Selects Line or Cell] --> B[Add Inline Annotation]
  B --> C[Generate Structured Prompt]
  C --> D[Antigravity Edits File]
  D --> E[fs.watch Auto-Reload]
  E --> F[Inline Diff Highlight]
```

---

## 6. Code & Configuration Snippets

```typescript
interface ReviewInstruction {
  filePath: string;
  severity: 'fix' | 'question' | 'refactor' | 'note';
  body: string;
}

export function formatSummary(items: ReviewInstruction[]): string {
  return items.map((item, idx) => `${idx + 1}. [${item.severity}] ${item.filePath}: ${item.body}`).join('\n');
}
```

```json
{
  "mcpServers": {
    "quillview": {
      "command": "node",
      "args": ["dist/electron/mcp-stdio.js"]
    }
  }
}
```
