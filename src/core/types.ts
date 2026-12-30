import type { LocaleSetting } from '../shared/i18n/types';

export type FileKind = 'markdown' | 'csv' | 'code';

export type EncodingId = 'utf-8' | 'utf-8-bom' | 'shift_jis';

export type LineEnding = 'LF' | 'CRLF';

export type LanguageId =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'json'
  | 'html'
  | 'css'
  | 'markdown'
  | 'shell'
  | 'yaml'
  | 'plaintext';

export interface WorkspaceNode {
  name: string;
  path: string; // absolute canonical path inside workspaceRoot
  relativePath: string;
  isDirectory: boolean;
  kind?: FileKind;
  children?: WorkspaceNode[];
}

export interface SelectionState {
  type: 'lines' | 'paragraph' | 'cell' | 'none';
  startLine?: number; // 1-based
  endLine?: number; // 1-based
  selectedText?: string;
  paragraphIndex?: number;
  csvRow?: number; // 0-based ORIGINAL data row index (CsvRow.index, excluding header)
  csvCol?: number; // 0-based column index
  csvColumnName?: string;
}

export type AnnotationTarget =
  | { kind: 'line-range'; startLine: number; endLine: number; snippet?: string }
  | { kind: 'md-paragraph'; paragraphIndex: number; snippet?: string }
  | { kind: 'csv-cell'; row: number; col: number; columnName: string; snippet?: string };

export type AnnotationSeverity = 'fix' | 'question' | 'refactor' | 'note';
export type AnnotationStatus = 'open' | 'resolved';

export interface Annotation {
  id: string;
  filePath: string;
  relativePath: string;
  target: AnnotationTarget;
  severity: AnnotationSeverity;
  body: string;
  status: AnnotationStatus;
  author: 'user' | 'mcp';
  createdAt: string; // ISO-8601
}

export interface TabState {
  id: string; // normalized filePath
  filePath: string;
  relativePath: string;
  fileName: string;
  kind: FileKind;
  language: LanguageId;
  encoding: EncodingId;
  lineEnding: LineEnding;
  content: string; // current buffer in renderer/editor
  diskContent: string; // latest content observed on disk
  previousDiskContent: string | null; // prior diskContent before auto-reload (for Diff highlight)
  diskHash: string; // SHA-256 hex of raw disk bytes
  dirty: boolean;
  externallyModified: boolean; // true only when external change occurred while dirty === true
  isVirtual?: boolean; // true for in-memory preview tabs created via MCP open_preview_tab
  isExternal?: boolean; // true for files opened from an allowed external root outside workspace
  selection: SelectionState;
}

// --- CSV Engine Types ---
export interface CsvRow {
  index: number; // 0-based original data row index (invariant across sort/filter)
  cells: string[];
}

export interface CsvTable {
  headers: string[];
  rows: CsvRow[];
}

export interface CsvQuery {
  globalFilter?: string;
  columnFilters?: Record<number, string>;
  sort?: { col: number; direction: 'asc' | 'desc' } | null;
  search?: string;
}

export interface CsvSearchMatch {
  visiblePos: number; // 0-based index into visibleIndices
  rowIndex: number; // original CsvRow.index
  col: number;
}

export interface CsvQueryResult {
  visibleIndices: number[]; // list of CsvRow.index values in display order
  searchMatches: CsvSearchMatch[];
  totalFiltered: number;
}

// --- Diff Engine Types ---
export type DiffLineKind = 'unchanged' | 'added' | 'removed';

export interface DiffLine {
  kind: DiffLineKind;
  oldLineNo?: number; // 1-based
  newLineNo?: number; // 1-based
  text: string;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffResult {
  lines: DiffLine[];
  hunks: DiffHunk[];
  stats: { added: number; removed: number; unchanged: number };
}

// --- Highlighter Types ---
export type TokenType =
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'operator'
  | 'punctuation'
  | 'tag'
  | 'attr'
  | 'plain';

export interface TokenSpan {
  type: TokenType;
  text: string;
}

export interface TokenizerState {
  inBlockComment?: boolean;
  blockQuoteDelim?: string | null;
}

// --- AI Action Types ---
export type AiProviderKind = 'mock' | 'gemini' | 'openai-compatible';
export type AiActionKind = 'explain' | 'review' | 'improve' | 'fix-annotations' | 'custom';

export type ThemeSetting = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface AppSettings {
  theme: ThemeSetting;
  locale: LocaleSetting;
  aiProvider: AiProviderKind;
  aiModel: string;
  aiBaseUrl: string;
  aiApiKey: string; // never persisted to repo; stored in userData or env
  mcpPort: number; // 0 = auto/ephemeral or preferred port e.g. 39420
  mcpAuthToken: string; // optional Bearer token for remote MCP clients (e.g. Meta Muse)
  mcpPublicUrl: string; // optional HTTPS tunnel endpoint URL (e.g. https://xxx.trycloudflare.com/mcp)
  mcpAllowedRoots: string[]; // optional external directories allowed for MCP open_file_tab (e.g. Antigravity artifacts)
}

export interface AiActionRequest {
  action: AiActionKind;
  customPrompt?: string;
  tab: Pick<TabState, 'filePath' | 'relativePath' | 'kind' | 'language' | 'content' | 'selection'>;
  annotations: Annotation[];
}

export interface AiActionResult {
  ok: boolean;
  provider: AiProviderKind;
  summary: string;
  proposedContent?: string;
  diff?: DiffResult;
  error?: string;
}

// --- MCP Observability Types ---
export interface McpToolCallLog {
  id: string;
  timestamp: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface McpStatus {
  running: boolean;
  host: '127.0.0.1';
  port: number;
  endpointUrl: string;
  recentCalls: McpToolCallLog[];
}
