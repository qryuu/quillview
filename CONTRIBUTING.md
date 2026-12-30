# Contributing to QuillView

Thank you for your interest in contributing to QuillView! This document outlines our development workflow, clean-room engineering standards, and pull request checklist.

## Clean-Room & Zero-Delegation Policy

QuillView is built as a self-contained, auditable open-source showcase:

1. **Clean-Room Core Logic**: All core logic under `src/core/` and `src/main/` (`encoding`, `csv`, `diff`, `highlighter`, `annotations`, `aiAction`, `watcher`, `fileService`, `mcpServer`) MUST be original TypeScript code written specifically for QuillView. Do not copy or paste implementations from other open-source repositories into core modules.
2. **No External Script Delegation**: Core modules and Main process services MUST NOT spawn external helper executables or scripts (`python`, `git`, `ripgrep`, `nkf`, `pandoc`, etc.). All parsing, encoding conversion, diffing, watching, and MCP serving execute natively within Node.js and Electron.
3. **No Secrets or Personal Paths**: Never commit API keys, tokens, `.env` files, or personal filesystem paths (e.g., `C:\Users\<name>\...` or `/Users/<name>/...`) into source, tests, fixtures, or documentation.

## Development Workflow

1. Fork the repository and create a feature branch from `main` (e.g., `feature/my-improvement` or `fix/csv-edge-case`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Implement your changes following TypeScript strict mode (`strict: true`).
4. Add or update unit, integration, or E2E tests covering your changes.
5. Verify everything passes locally before opening a Pull Request:
   ```bash
   npm run typecheck
   npm run build
   npm run test:unit
   npm run test:integration
   npm run test:e2e
   ```

## Architecture Boundaries

- **`src/core/`**: Pure TypeScript only — MUST NOT import `electron`, Node `fs`/`child_process`, or DOM APIs.
- **`src/shared/`**: Typed IPC channel constants and shared interface contracts (`window.quillView`).
- **`src/main/`**: Electron Main process, security boundaries, file watcher, and embedded MCP server.
- **`src/renderer/`**: React UI components and renderer state; communicates with Main exclusively via `window.quillView`.

## Pull Request Checklist

- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run build` succeeds for both `tsconfig.node.json` and Vite
- [ ] Unit, integration, and Electron E2E tests pass (`npm test`)
- [ ] No hardcoded API keys, credentials, or user-specific paths
- [ ] Documentation (`README.md`, `docs/DESIGN.md`) updated if public interfaces or architecture changed
