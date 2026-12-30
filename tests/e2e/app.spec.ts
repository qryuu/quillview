import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const ROOT_DIR = process.cwd();
const MAIN_ENTRY = path.resolve(ROOT_DIR, 'dist', 'electron', 'main', 'main.js');
const SAMPLES_DIR = path.resolve(ROOT_DIR, 'samples');

interface TestContext {
  electronApp: ElectronApplication;
  page: Page;
  workspaceDir: string;
  userDataDir: string;
  errors: string[];
}

async function launchTestApp(options?: {
  locale?: 'auto' | 'en' | 'ja';
}): Promise<TestContext> {
  const workspaceDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-e2e-ws-'));
  const userDataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-e2e-ud-'));
  await fs.promises.cp(SAMPLES_DIR, workspaceDir, { recursive: true });

  const launchArgs = [
    MAIN_ENTRY,
    '--workspace',
    workspaceDir,
    '--mcp-port',
    '0',
    '--user-data-dir',
    userDataDir,
    '--locale',
    options?.locale ?? 'en',
  ];
  if (process.platform === 'linux') {
    launchArgs.push('--no-sandbox');
  }

  const electronApp = await electron.launch({
    args: launchArgs,
    env: {
      ...process.env,
      QUILLVIEW_AI_PROVIDER: 'mock',
    },
  });

  const page = await electronApp.firstWindow();
  const errors: string[] = [];

  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore harmless devtools/autofill noise if any; catch real runtime errors
      if (!text.includes('DevTools')) {
        errors.push(`console.error: ${text}`);
      }
    }
  });

  await expect(page.getByTestId('sidebar-tree')).toBeVisible();
  await expect(page.getByTestId('empty-workspace-state')).toBeVisible();

  return { electronApp, page, workspaceDir, userDataDir, errors };
}

async function closeTestApp(ctx: TestContext): Promise<void> {
  try {
    await ctx.electronApp.close();
  } catch {
    // ignore close race
  }
  await fs.promises.rm(ctx.workspaceDir, { recursive: true, force: true });
  await fs.promises.rm(ctx.userDataDir, { recursive: true, force: true });
}

async function waitForDiscoveryEndpoint(userDataDir: string): Promise<string> {
  const filePath = path.join(userDataDir, 'mcp-endpoint.json');
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        if (typeof parsed.endpointUrl === 'string' && parsed.endpointUrl.length > 0) {
          return parsed.endpointUrl;
        }
      } catch {
        // retry if half-written
      }
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

async function callMcpTool(endpointUrl: string, id: number, name: string, args: Record<string, unknown>) {
  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  expect(res.status).toBe(200);
  const json = await res.json();
  expect(json.error).toBeUndefined();
  return json.result;
}

test.describe('QuillView E2E', () => {
  test('renders 3-pane layout cleanly and handles Markdown (GFM, Mermaid, KaTeX, SVG asset, edit & save)', async () => {
    const ctx = await launchTestApp();
    try {
      const { page, workspaceDir, errors } = ctx;

      // Verify 3-pane + statusbar layout geometry
      const sidebarBox = await page.getByTestId('sidebar').boundingBox();
      const centerBox = await page.getByTestId('center-workspace').boundingBox();
      const inspectorBox = await page.getByTestId('inspector-panel').boundingBox();
      const statusBox = await page.getByTestId('statusbar').boundingBox();

      expect(sidebarBox).not.toBeNull();
      expect(centerBox).not.toBeNull();
      expect(inspectorBox).not.toBeNull();
      expect(statusBox).not.toBeNull();

      expect(sidebarBox!.width).toBeGreaterThan(150);
      expect(centerBox!.width).toBeGreaterThan(300);
      expect(inspectorBox!.width).toBeGreaterThan(200);
      expect(statusBox!.height).toBeGreaterThan(18);
      expect(sidebarBox!.x + sidebarBox!.width).toBeLessThanOrEqual(centerBox!.x + 2);
      expect(centerBox!.x + centerBox!.width).toBeLessThanOrEqual(inspectorBox!.x + 2);
      expect(statusBox!.y).toBeGreaterThanOrEqual(centerBox!.y + centerBox!.height - 2);

      // Open showcase.md
      await page.getByTestId('tree-file-showcase.md').click();
      const mdBody = page.getByTestId('markdown-body');
      await expect(mdBody).toBeVisible();

      // GFM elements: table, task list checkbox, strikethrough
      await expect(mdBody.locator('table')).toBeVisible();
      await expect(mdBody.locator('input[type="checkbox"]').first()).toBeVisible();
      await expect(mdBody.locator('del')).toBeVisible();

      // KaTeX math
      await expect(mdBody.locator('.katex').first()).toBeVisible();

      // Mermaid SVG
      await expect(mdBody.getByTestId('mermaid-diagram').locator('svg')).toBeVisible({
        timeout: 15000,
      });

      // Local relative image via quillview-asset://
      const img = mdBody.locator('img[alt="QuillView Architecture"]');
      await expect(img).toBeVisible();
      const imgSrc = await img.getAttribute('src');
      expect(imgSrc).toMatch(/^quillview-asset:\/\//);
      await expect
        .poll(async () =>
          img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
        )
        .toBe(true);

      // Paragraph selection
      await mdBody.locator('[data-paragraph-index="1"]').click();
      await expect(page.getByTestId('status-selection')).toContainText('Paragraph #2');

      // Edit & Save
      await page.getByTestId('mode-md-edit').click();
      const editor = page.getByTestId('markdown-editor-textarea');
      await expect(editor).toBeVisible();
      const currentMd = await editor.inputValue();
      await editor.fill(`${currentMd}\n\nE2E_MD_SAVED_MARKER\n`);
      await expect(page.getByTestId('tab-dirty-showcase.md')).toBeVisible();

      await page.getByTestId('save-btn').click();
      await expect(page.getByTestId('tab-dirty-showcase.md')).toHaveCount(0);

      const diskMd = await fs.promises.readFile(path.join(workspaceDir, 'showcase.md'), 'utf-8');
      expect(diskMd).toContain('E2E_MD_SAVED_MARKER');

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('displays Shift_JIS CSV, handles 10k virtual scroll/sort/filter/search/edit, and confirms lossy Shift_JIS save', async () => {
    const ctx = await launchTestApp();
    try {
      const { page, workspaceDir, errors } = ctx;

      // 1. Open Shift_JIS CSV
      await page.getByTestId('tree-file-sales_sjis.csv').click();
      await expect(page.getByTestId('status-encoding')).toHaveText('Shift_JIS');
      await expect(page.getByTestId('csv-header-4')).toContainText('売上高');
      await expect(page.getByTestId('csv-cell-0-2')).toContainText('東京本社');
      await expect(page.getByTestId('csv-cell-0-3')).toContainText('①年間契約');
      await expect(page.getByTestId('csv-cell-1-1')).toContainText('㈱サンプル商事');

      // 2. Open 10,000-row CSV
      await page.getByTestId('tree-file-transactions_10k.csv').click();
      await expect(page.getByTestId('csv-row-count')).toHaveText('10,000 / 10,000 rows');

      // Virtual scroll renders only a small slice of rows in DOM
      const renderedRows = await page.locator('[data-testid^="csv-row-"]').count();
      expect(renderedRows).toBeGreaterThan(5);
      expect(renderedRows).toBeLessThan(80);

      // Sort by amount (col 4) asc -> desc -> none
      await page.getByTestId('csv-sort-btn-4').click();
      await expect(page.getByTestId('csv-header-4')).toHaveAttribute('aria-sort', 'ascending');
      await page.getByTestId('csv-sort-btn-4').click();
      await expect(page.getByTestId('csv-header-4')).toHaveAttribute('aria-sort', 'descending');
      await page.getByTestId('csv-sort-btn-4').click();
      await expect(page.getByTestId('csv-header-4')).toHaveAttribute('aria-sort', 'none');

      // Column filter
      await page.getByTestId('csv-col-filter-2').fill('Fukuoka');
      await expect(page.getByTestId('csv-row-count')).toHaveText('2,000 / 10,000 rows');
      await page.getByTestId('csv-col-filter-2').fill('');
      await expect(page.getByTestId('csv-row-count')).toHaveText('10,000 / 10,000 rows');

      // Multi-match search + Next/Prev navigation
      const searchInput = page.getByTestId('csv-search-input');
      await searchInput.fill('Tokyo');
      await expect(page.getByTestId('csv-search-counter')).toHaveText('1 / 2000');
      await page.getByTestId('csv-search-next').click();
      await expect(page.getByTestId('csv-search-counter')).toHaveText('2 / 2000');
      await page.getByTestId('csv-search-prev').click();
      await expect(page.getByTestId('csv-search-counter')).toHaveText('1 / 2000');

      // Search ROW_9999_TARGET near bottom -> auto-scrolls virtual container
      await searchInput.fill('ROW_9999_TARGET');
      await expect(page.getByTestId('csv-search-counter')).toHaveText('1 / 1');
      await expect(page.getByTestId('csv-cell-9998-6')).toBeVisible();

      const scrollTopAfterSearch = await page
        .getByTestId('csv-scroll-container')
        .evaluate((el) => el.scrollTop);
      expect(scrollTopAfterSearch).toBeGreaterThan(100000);

      // Inline cell edit at row 9998, col 5 (status) + Save
      await page.getByTestId('csv-cell-9998-5').dblclick();
      const cellEditor = page.getByTestId('csv-cell-editor');
      await expect(cellEditor).toBeVisible();
      await cellEditor.fill('verified');
      await cellEditor.press('Enter');
      await expect(page.getByTestId('tab-dirty-transactions_10k.csv')).toBeVisible();

      await page.getByTestId('save-btn').click();
      await expect(page.getByTestId('tab-dirty-transactions_10k.csv')).toHaveCount(0);
      const txDisk = await fs.promises.readFile(
        path.join(workspaceDir, 'transactions_10k.csv'),
        'utf-8',
      );
      expect(txDisk).toContain('TX-09999,2025-03-22,Fukuoka,Consulting,182181,verified,ROW_9999_TARGET');

      // 3. UTF-8 -> Shift_JIS conversion with unmappable character triggers lossy warning modal
      await page.getByTestId('tree-file-users_utf8.csv').click();
      await expect(page.getByTestId('status-encoding')).toHaveText('UTF-8');

      await page.getByTestId('csv-cell-0-1').dblclick();
      const utf8CellEditor = page.getByTestId('csv-cell-editor');
      await utf8CellEditor.fill('田中 太郎 😀');
      await utf8CellEditor.press('Enter');

      await page.getByTestId('encoding-select').selectOption('shift_jis');
      await expect(page.getByTestId('lossy-confirm-dialog')).toBeVisible();
      await expect(page.getByTestId('lossy-unmappable-chars')).toContainText('😀');

      await page.getByTestId('lossy-confirm-btn').click();
      await expect(page.getByTestId('lossy-confirm-dialog')).not.toBeVisible();
      await expect(page.getByTestId('status-encoding')).toHaveText('Shift_JIS');

      const usersBytes = await fs.promises.readFile(path.join(workspaceDir, 'users_utf8.csv'));
      const decodedUsersSjis = new TextDecoder('shift_jis', { fatal: true }).decode(usersBytes);
      expect(decodedUsersSjis).toContain('田中 太郎 ?');

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('highlights code, saves edits, and auto-reloads external changes with Diff view', async () => {
    const ctx = await launchTestApp();
    try {
      const { page, workspaceDir, errors } = ctx;

      await page.getByTestId('tree-file-sample_code.ts').click();
      const codeEditor = page.getByTestId('code-line-editor');
      await expect(codeEditor).toBeVisible();
      expect(await codeEditor.locator('.tok-keyword').count()).toBeGreaterThan(3);
      expect(await codeEditor.locator('.tok-type').count()).toBeGreaterThan(2);
      expect(await codeEditor.locator('.tok-comment').count()).toBeGreaterThan(1);

      await page.getByTestId('code-line-10').click();
      await expect(page.getByTestId('status-selection')).toHaveText('Line 10');

      // Edit & save via code buffer mode
      await page.getByTestId('mode-code-edit').click();
      const textarea = page.getByTestId('code-editor-textarea');
      const initialCode = await textarea.inputValue();
      await textarea.fill(`${initialCode}\n// E2E_LOCAL_SAVE\n`);
      await page.getByTestId('save-btn').click();
      await expect(page.getByTestId('tab-dirty-sample_code.ts')).toHaveCount(0);

      await page.getByTestId('mode-code-highlight').click();
      const savedDisk = await fs.promises.readFile(path.join(workspaceDir, 'sample_code.ts'), 'utf-8');
      expect(savedDisk).toContain('// E2E_LOCAL_SAVE');

      // External modification while clean -> auto-reload + diff banner
      await new Promise((r) => setTimeout(r, 250));
      await fs.promises.writeFile(
        path.join(workspaceDir, 'sample_code.ts'),
        `${savedDisk}// EXTERNAL_AI_UPDATE\n`,
        'utf-8',
      );

      await expect(page.getByTestId('external-autoreload-banner')).toBeVisible({ timeout: 5000 });
      await expect(codeEditor).toContainText('// EXTERNAL_AI_UPDATE');

      await page.getByTestId('autoreload-view-diff-btn').click();
      await expect(page.getByTestId('diff-overlay')).toBeVisible();
      await expect(page.getByTestId('diff-added-count')).toHaveText('+1');
      await expect(page.getByTestId('diff-line-added')).toContainText('// EXTERNAL_AI_UPDATE');

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('bridges MCP live state, builds structured prompt, and runs mock AI Action apply', async () => {
    const ctx = await launchTestApp();
    try {
      const { page, userDataDir, errors } = ctx;
      const endpointUrl = await waitForDiscoveryEndpoint(userDataDir);

      // 1. Open sample_script.py via MCP open_file_tab
      await callMcpTool(endpointUrl, 1, 'open_file_tab', {
        filePath: 'sample_script.py',
        startLine: 5,
        endLine: 9,
      });

      await expect(page.getByTestId('tab-item-sample_script.py')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('status-selection')).toHaveText('Lines 5-9');

      // 2. Verify get_open_files and get_active_context reflect live selection
      const openFilesResult = await callMcpTool(endpointUrl, 2, 'get_open_files', {});
      const openFilesPayload = JSON.parse(openFilesResult.content[0].text);
      expect(openFilesPayload.openFiles).toHaveLength(1);
      expect(openFilesPayload.openFiles[0].relativePath).toBe('sample_script.py');

      const activeCtxResult = await callMcpTool(endpointUrl, 3, 'get_active_context', {
        includeContent: false,
      });
      const activeCtxPayload = JSON.parse(activeCtxResult.content[0].text);
      expect(activeCtxPayload.selection).toEqual({
        type: 'lines',
        startLine: 5,
        endLine: 9,
      });

      // 3. Add MCP comment and verify live UI update + get_comments
      await callMcpTool(endpointUrl, 4, 'add_comment', {
        filePath: 'sample_script.py',
        startLine: 8,
        endLine: 8,
        severity: 'refactor',
        body: 'MCP: consider validating negative amount_jpy',
      });

      await expect(page.getByTestId('inspector-panel')).toContainText(
        'MCP: consider validating negative amount_jpy',
      );

      const commentsResult = await callMcpTool(endpointUrl, 5, 'get_comments', {
        filePath: 'sample_script.py',
      });
      expect(JSON.parse(commentsResult.content[0].text).comments).toHaveLength(1);

      // 4. Add user inline annotation and inspect structured prompt (Markdown + JSON)
      await page.getByTestId('annotation-input').fill('User: add docstring example');
      await page.getByTestId('annotation-submit-btn').click();

      const promptPreview = page.getByTestId('structured-prompt-preview');
      await expect(promptPreview).toContainText('MCP: consider validating negative amount_jpy');
      await expect(promptPreview).toContainText('User: add docstring example');

      await page.getByTestId('prompt-format-json').click();
      const jsonPromptText = await promptPreview.innerText();
      const parsedPrompt = JSON.parse(jsonPromptText);
      expect(parsedPrompt.openCount).toBe(2);

      // 5. Run single-shot AI Action (mock) and apply proposed diff to buffer
      await page.getByTestId('inspector-tab-ai').click();
      await page.getByTestId('ai-action-select').selectOption('fix-annotations');
      await page.getByTestId('run-ai-action-btn').click();

      await expect(page.getByTestId('ai-result-card')).toBeVisible();
      await expect(page.getByTestId('ai-result-summary')).toContainText('fix-annotations');
      await expect(page.getByTestId('ai-result-diff-preview')).toContainText(
        'User: add docstring example',
      );

      await page.getByTestId('apply-ai-proposal-btn').click();
      await expect(page.getByTestId('tab-dirty-sample_script.py')).toBeVisible();
      await expect(page.getByTestId('code-line-editor')).toContainText(
        'QuillView (fix): User: add docstring example',
      );

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('supports Japanese UI, native menu localization, and live language switching', async () => {
    const ctx = await launchTestApp({ locale: 'ja' });
    try {
      const { electronApp, page, userDataDir, errors } = ctx;

      // Verify Japanese UI labels
      await expect(page.getByTestId('sidebar')).toContainText('エクスプローラー');
      await expect(page.getByTestId('open-folder-btn')).toHaveText('フォルダを開く');
      await expect(page.getByTestId('open-settings-btn')).toContainText('設定');
      await expect(page.getByTestId('locale-toggle-btn')).toContainText('日本語');

      // Verify Electron native application menu is localized in Japanese
      const jaMenuLabels = await electronApp.evaluate(({ Menu }) => {
        const menu = Menu.getApplicationMenu();
        return menu ? menu.items.map((item) => item.label) : [];
      });
      expect(jaMenuLabels).toContain('ファイル');
      expect(jaMenuLabels).toContain('編集');
      expect(jaMenuLabels).toContain('表示');
      expect(jaMenuLabels).toContain('言語 (Language)');

      // Toggle language to English from status bar
      await page.getByTestId('locale-toggle-btn').click();
      await expect(page.getByTestId('open-folder-btn')).toHaveText('Open Folder');
      await expect(page.getByTestId('open-settings-btn')).toContainText('Settings');
      await expect(page.getByTestId('locale-toggle-btn')).toContainText('English');

      // Native menu updates live to English
      const enMenuLabels = await electronApp.evaluate(({ Menu }) => {
        const menu = Menu.getApplicationMenu();
        return menu ? menu.items.map((item) => item.label) : [];
      });
      expect(enMenuLabels).toContain('File');
      expect(enMenuLabels).toContain('Edit');
      expect(enMenuLabels).toContain('View');
      expect(enMenuLabels).toContain('Language');

      // Verify persisted locale in userData settings.json
      const savedSettings = JSON.parse(
        await fs.promises.readFile(path.join(userDataDir, 'settings.json'), 'utf-8')
      );
      expect(savedSettings.locale).toBe('en');

      // Switch back to Japanese via Settings modal
      await page.getByTestId('open-settings-btn').click();
      await expect(page.getByTestId('settings-modal')).toBeVisible();
      await page.getByTestId('settings-locale-select').selectOption('ja');
      await page.getByTestId('settings-save-btn').click();
      await expect(page.getByTestId('open-folder-btn')).toHaveText('フォルダを開く');

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('supports Cloud Meta Muse remote MCP Bearer auth and propose_file_edit workflow', async () => {
    const ctx = await launchTestApp({ locale: 'ja' });
    try {
      const { page, workspaceDir, userDataDir, errors } = ctx;
      const endpointUrl = await waitForDiscoveryEndpoint(userDataDir);

      // Configure Bearer token via Settings modal
      await page.getByTestId('open-settings-btn').click();
      await expect(page.getByTestId('settings-modal')).toBeVisible();
      await page.getByTestId('settings-mcp-generate-token-btn').click();
      const generatedToken = await page.getByTestId('settings-mcp-token-input').inputValue();
      expect(generatedToken).toMatch(/^qv_[0-9a-f]{48}$/);
      await page.getByTestId('settings-save-btn').click();

      // Remote MCP panel reflects Bearer protection
      await page.getByTestId('inspector-tab-mcp').click();
      await expect(page.getByTestId('mcp-auth-badge')).toHaveText('Bearer 認証保護中');

      // Unauthenticated request is rejected with 401
      const unauthRes = await fetch(endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(unauthRes.status).toBe(401);

      // Authenticated propose_file_edit updates unsaved buffer in UI without writing to disk
      const origMd = await fs.promises.readFile(path.join(workspaceDir, 'showcase.md'), 'utf-8');
      const proposedMd = `${origMd}\n\n## Meta Muse Cloud Edit\n`;
      const authRes = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${generatedToken}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'propose_file_edit',
            arguments: {
              filePath: 'showcase.md',
              content: proposedMd,
              summary: 'Add Meta Muse section',
            },
          },
        }),
      });
      expect(authRes.status).toBe(200);

      // UI shows dirty indicator and updated content while disk remains untouched
      await expect(page.getByTestId('tab-dirty-showcase.md')).toBeVisible();
      await expect(page.getByTestId('markdown-body')).toContainText('Meta Muse Cloud Edit');
      const diskCheck = await fs.promises.readFile(path.join(workspaceDir, 'showcase.md'), 'utf-8');
      expect(diskCheck).toBe(origMd);

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
    }
  });

  test('opens external artifact via mcpAllowedRoots and renders in-memory open_preview_tab', async () => {
    const ctx = await launchTestApp({ locale: 'ja' });
    const externalDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-e2e-ext-'));
    try {
      const { page, userDataDir, errors } = ctx;
      const endpointUrl = await waitForDiscoveryEndpoint(userDataDir);

      const artifactPath = path.join(externalDir, 'teamwork_artifact.md');
      await fs.promises.writeFile(
        artifactPath,
        '# External Artifact\n\nOpened safely via Allowed Roots.\n',
        'utf-8',
      );

      // Register externalDir in Settings modal
      await page.getByTestId('open-settings-btn').click();
      await expect(page.getByTestId('settings-modal')).toBeVisible();
      await page.getByTestId('settings-mcp-allowed-roots-input').fill(externalDir);
      await page.getByTestId('settings-save-btn').click();

      // Open external artifact via MCP open_file_tab
      await callMcpTool(endpointUrl, 1, 'open_file_tab', { filePath: artifactPath });
      await expect(page.getByTestId('tab-external-badge-teamwork_artifact.md')).toHaveText('外部');
      await expect(page.getByTestId('markdown-body')).toContainText('Opened safely via Allowed Roots.');

      // Open in-memory preview tab via MCP open_preview_tab (no local file required)
      await callMcpTool(endpointUrl, 2, 'open_preview_tab', {
        title: 'Cloud Report.md',
        content: '# Cloud Meta Muse Report\n\n| Item | Status |\n|---|---|\n| Preview | Ready |\n',
      });
      await expect(page.getByTestId('tab-preview-badge-Cloud Report.md')).toHaveText('プレビュー');
      await expect(page.getByTestId('save-btn')).toContainText('名前を付けて保存...');
      await expect(page.getByTestId('markdown-body')).toContainText('Cloud Meta Muse Report');
      await expect(page.getByTestId('markdown-body').locator('table')).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      await closeTestApp(ctx);
      await fs.promises.rm(externalDir, { recursive: true, force: true });
    }
  });
});
