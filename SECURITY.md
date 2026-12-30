# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `0.1.x` (current MVP) | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in QuillView, please **do not** open a public GitHub issue with exploit details. Instead:

1. Report the issue privately to the repository maintainers via GitHub Security Advisories (*Security -> Advisories -> Report a vulnerability*) on the repository.
2. Include a clear description of the issue, affected version/platform, steps to reproduce, and potential impact.
3. Maintainers will acknowledge receipt promptly and coordinate a fix before public disclosure.

## Security Architecture

QuillView is designed with defense-in-depth for safely viewing untrusted workspace files alongside AI agents:

- **Electron Process Isolation**:
  - `BrowserWindow` runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
  - Only the strictly typed `window.quillView` facade is exposed via `contextBridge`.
- **Workspace Path Traversal Guard**:
  - All file reads, writes, tab opens, and MCP requests pass through `resolveSafeWorkspacePath`, which canonicalizes paths (`path.resolve` + `fs.realpathSync`) and rejects any path or symlink escaping the active `workspaceRoot`.
- **Scoped Asset Protocol (`quillview-asset://`)**:
  - Relative Markdown images are resolved strictly as workspace-relative paths and served only for safe image extensions (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) within `workspaceRoot`.
- **Markdown, Math & Diagram Sanitization**:
  - Rendered Markdown HTML is sanitized via `DOMPurify` with an explicit URI allowlist (`https?`, `quillview-asset:`, and safe raster `data:image/*`).
  - Mermaid diagrams execute with `securityLevel: 'strict'`.
  - KaTeX stylesheets and fonts are bundled locally with zero external CDN requests.
  - Content Security Policy (CSP) restricts `script-src 'self'`.
- **Loopback-Only Embedded MCP Server**:
  - The embedded HTTP JSON-RPC 2.0 MCP server binds exclusively to `127.0.0.1` (never `0.0.0.0`), preventing remote network access.
- **Credential & Configuration Separation**:
  - No API keys or secrets are stored in the repository. Optional external AI provider keys are supplied via environment variables (`QUILLVIEW_AI_API_KEY`) or stored locally inside Electron's OS-specific `userData` directory (`settings.json`).
