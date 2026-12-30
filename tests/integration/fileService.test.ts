import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildWorkspaceTree,
  readWorkspaceFile,
  resolveSafeWorkspacePath,
  writeWorkspaceFile,
} from '../../src/main/fileService';

const SAMPLES_DIR = path.resolve(process.cwd(), 'samples');

describe('fileService integration', () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-fs-'));
    await fs.promises.cp(SAMPLES_DIR, path.join(tempRoot, 'samples'), { recursive: true });
    await fs.promises.mkdir(path.join(tempRoot, 'node_modules', 'pkg'), { recursive: true });
    await fs.promises.writeFile(path.join(tempRoot, 'node_modules', 'pkg', 'index.js'), 'x');
    await fs.promises.mkdir(path.join(tempRoot, '.git'), { recursive: true });
    await fs.promises.writeFile(path.join(tempRoot, '.git', 'HEAD'), 'ref: refs/heads/main');
  });

  afterEach(async () => {
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  });

  it('resolves valid workspace paths and rejects traversal outside workspace', () => {
    const okPath = resolveSafeWorkspacePath(tempRoot, 'samples/showcase.md');
    expect(okPath).toBe(fs.realpathSync(path.join(tempRoot, 'samples', 'showcase.md')));

    const newFilePath = resolveSafeWorkspacePath(tempRoot, 'nested/new-note.md');
    expect(newFilePath).toBe(path.join(fs.realpathSync(tempRoot), 'nested', 'new-note.md'));

    expect(() => resolveSafeWorkspacePath(tempRoot, '../outside.txt')).toThrow(
      /escapes workspace boundary/i,
    );
    expect(() =>
      resolveSafeWorkspacePath(tempRoot, path.resolve(tempRoot, '..', 'outside-abs.txt')),
    ).toThrow(/escapes workspace boundary/i);
  });

  it('builds workspace tree ignoring node_modules and .git and classifying file kinds', async () => {
    const tree = await buildWorkspaceTree(tempRoot);
    const names = tree.map((n) => n.name);
    expect(names).toContain('samples');
    expect(names).not.toContain('node_modules');
    expect(names).not.toContain('.git');

    const samplesDir = tree.find((n) => n.name === 'samples');
    expect(samplesDir?.isDirectory).toBe(true);
    const childKinds = new Map(
      (samplesDir?.children ?? []).filter((c) => !c.isDirectory).map((c) => [c.name, c.kind]),
    );
    expect(childKinds.get('showcase.md')).toBe('markdown');
    expect(childKinds.get('sales_sjis.csv')).toBe('csv');
    expect(childKinds.get('sample_code.ts')).toBe('code');
  });

  it('reads Shift_JIS and enforces lossy write guard unless forceLossy is true', async () => {
    const sjisRead = await readWorkspaceFile(tempRoot, 'samples/sales_sjis.csv');
    expect(sjisRead.encoding).toBe('shift_jis');
    expect(sjisRead.content).toContain('売上高');
    expect(sjisRead.content).toContain('①年間契約');

    const blocked = await writeWorkspaceFile(
      tempRoot,
      'samples/lossy_test.csv',
      '項目,値\nテスト😀,100\n',
      'shift_jis',
      'LF',
    );
    expect(blocked).toEqual({
      ok: false,
      lossy: true,
      unmappable: ['😀'],
    });
    expect(fs.existsSync(path.join(tempRoot, 'samples', 'lossy_test.csv'))).toBe(false);

    const forced = await writeWorkspaceFile(
      tempRoot,
      'samples/lossy_test.csv',
      '項目,値\nテスト😀,100\n',
      'shift_jis',
      'LF',
      { forceLossy: true },
    );
    expect(forced.ok).toBe(true);
    if (forced.ok) {
      expect(forced.writtenContent).toBe('項目,値\nテスト?,100\n');
    }
  });
});
