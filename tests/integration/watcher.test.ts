import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppStateManager } from '../../src/main/appState';
import { SettingsManager } from '../../src/main/settings';
import type { ExternalFileChangeEvent } from '../../src/shared/ipc';

function waitFor(
  predicate: () => boolean,
  timeoutMs = 4000,
  intervalMs = 40,
): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for condition`));
        return;
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

describe('watcher + AppStateManager integration', () => {
  let workspaceDir: string;
  let userDataDir: string;
  let targetFile: string;
  let appState: AppStateManager;
  let externalEvents: ExternalFileChangeEvent[];

  beforeEach(async () => {
    workspaceDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-watch-ws-'));
    userDataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-watch-ud-'));
    targetFile = path.join(workspaceDir, 'notes.md');
    await fs.promises.writeFile(targetFile, '# Initial\nLine 1\n', 'utf-8');

    externalEvents = [];
    const settingsManager = new SettingsManager({ userDataDir });
    appState = new AppStateManager({
      settingsManager,
      enableWatcher: true,
      watcherDebounceMs: 60,
      onExternalFileChange: (evt) => externalEvents.push(evt),
    });

    await appState.setWorkspace(workspaceDir);
    await appState.openFile('notes.md');
    // Allow OS fs.watch handle to settle before mutating files
    await new Promise((r) => setTimeout(r, 150));
  });

  afterEach(async () => {
    appState.dispose();
    await fs.promises.rm(workspaceDir, { recursive: true, force: true });
    await fs.promises.rm(userDataDir, { recursive: true, force: true });
  });

  it('suppresses self-write events when saving through AppStateManager', async () => {
    const tab = appState.getActiveTab()!;
    appState.updateTabContent(tab.id, '# Initial\nLine 1\nSelf edit\n');
    const saved = await appState.saveFile(tab.id);
    expect(saved.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 350));
    expect(externalEvents).toHaveLength(0);
    expect(appState.getActiveTab()!.dirty).toBe(false);
    expect(appState.getActiveTab()!.externallyModified).toBe(false);
  });

  it('auto-reloads clean tabs on external change and stores previousDiskContent for diff', async () => {
    const tab = appState.getActiveTab()!;
    expect(tab.dirty).toBe(false);

    await fs.promises.writeFile(targetFile, '# Initial\nLine 1\nExternal addition\n', 'utf-8');
    await waitFor(() => externalEvents.length === 1);

    const evt = externalEvents[0];
    expect(evt.autoReloaded).toBe(true);
    expect(evt.previousDiskContent).toBe('# Initial\nLine 1\n');
    expect(evt.diskContent).toBe('# Initial\nLine 1\nExternal addition\n');

    const updatedTab = appState.getActiveTab()!;
    expect(updatedTab.content).toBe('# Initial\nLine 1\nExternal addition\n');
    expect(updatedTab.previousDiskContent).toBe('# Initial\nLine 1\n');
    expect(updatedTab.dirty).toBe(false);
    expect(updatedTab.externallyModified).toBe(false);
  });

  it('preserves dirty buffer and flags externallyModified on external conflict', async () => {
    const tab = appState.getActiveTab()!;
    appState.updateTabContent(tab.id, '# Initial\nUnsaved user edit\n');
    expect(tab.dirty).toBe(true);

    await fs.promises.writeFile(targetFile, '# Initial\nExternal conflicting edit\n', 'utf-8');
    await waitFor(() => externalEvents.length === 1);

    const evt = externalEvents[0];
    expect(evt.autoReloaded).toBe(false);

    const updatedTab = appState.getActiveTab()!;
    expect(updatedTab.content).toBe('# Initial\nUnsaved user edit\n');
    expect(updatedTab.diskContent).toBe('# Initial\nExternal conflicting edit\n');
    expect(updatedTab.dirty).toBe(true);
    expect(updatedTab.externallyModified).toBe(true);
  });
});
