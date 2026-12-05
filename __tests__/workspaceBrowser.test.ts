import {FILE_BROWSER_LIMITS} from '../src/config/appConfig';
import {FileToolError} from '../src/features/extensions/fileToolError';
import {
  browseDirectory,
  countEntries,
  deleteEntry,
  renameFile,
  renameTarget,
  searchWorkspace,
} from '../src/features/files/workspaceBrowser';
import {createTestWorkspace} from '../test-support/fileWorkspace';

describe('browseDirectory', () => {
  it('returns full paths, metadata and kinds with folders first', async () => {
    const {workspace} = createTestWorkspace(
      {
        'workspace/b.md': 'bb',
        'workspace/a.md': 'a',
        'workspace/dir/c.md': 'ccc',
      },
      {'workspace/a.md': 2000, 'workspace/b.md': 1000},
    );
    const result = await browseDirectory(workspace, 'workspace');
    expect(result.total).toBe(3);
    expect(result.truncated).toBe(false);
    expect(result.entries.map(entry => entry.name)).toEqual([
      'dir',
      'a.md',
      'b.md',
    ]);
    expect(
      result.entries.find(entry => entry.path === 'workspace/a.md'),
    ).toMatchObject({
      kind: 'markdown',
      size: 1,
      mtime: 2000,
    });
  });

  it('caps the listing at maxEntries and reports the full total', async () => {
    const total = FILE_BROWSER_LIMITS.maxEntries + 20;
    const files = Object.fromEntries(
      Array.from({length: total}, (_, index) => [
        `workspace/f${String(index).padStart(3, '0')}.md`,
        'x',
      ]),
    );
    const {workspace} = createTestWorkspace(files);
    const result = await browseDirectory(workspace, 'workspace');
    expect(result.total).toBe(total);
    expect(result.entries).toHaveLength(FILE_BROWSER_LIMITS.maxEntries);
    expect(result.truncated).toBe(true);
  });

  it('supports a trailing slash and rejects a missing directory', async () => {
    const {workspace} = createTestWorkspace({'workspace/a.md': 'a'});
    await expect(
      browseDirectory(workspace, 'workspace/'),
    ).resolves.toMatchObject({total: 1});
    await expect(
      browseDirectory(workspace, 'workspace/missing'),
    ).rejects.toThrow('目录不存在');
  });
});

describe('searchWorkspace', () => {
  it('matches relative paths case-insensitively', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/reports/Weekly.md': 'a',
      'workspace/reports/notes.txt': 'b',
      'workspace/other.md': 'c',
    });
    const result = await searchWorkspace(workspace, 'WEEKLY');
    expect(result.total).toBe(1);
    expect(result.entries[0]).toMatchObject({
      path: 'workspace/reports/Weekly.md',
      kind: 'markdown',
    });
  });

  it('returns an empty result for a blank query', async () => {
    const {workspace} = createTestWorkspace({'workspace/a.md': 'a'});
    await expect(searchWorkspace(workspace, '   ')).resolves.toEqual({
      entries: [],
      total: 0,
      truncated: false,
    });
  });

  it('ignores the internal workspace prefix when matching', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/reports/weekly.md': 'b',
    });
    await expect(
      searchWorkspace(workspace, 'workspace'),
    ).resolves.toMatchObject({total: 0});
    await expect(searchWorkspace(workspace, 'reports')).resolves.toMatchObject({
      total: 1,
    });
  });
});

describe('countEntries', () => {
  it('counts a file, a directory and the root', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/dir/b.md': 'b',
      'workspace/dir/c.md': 'c',
    });
    expect(await countEntries(workspace, 'workspace/a.md')).toBe(1);
    expect(await countEntries(workspace, 'workspace/dir')).toBe(2);
    expect(await countEntries(workspace, 'workspace')).toBe(3);
  });
});

describe('renameTarget', () => {
  it('accepts a normal name in the same directory', () => {
    expect(renameTarget('workspace/dir/a.md', ' b.md ')).toBe(
      'workspace/dir/b.md',
    );
  });

  it.each(['', '   ', '.', '..', 'a/b.md', 'a\\b.md', 'a:b.md', 'a\u0000.md'])(
    'rejects %s',
    name => {
      expect(() => renameTarget('workspace/a.md', name)).toThrow(FileToolError);
    },
  );

  it('rejects the unchanged name and an overlong path', () => {
    expect(() => renameTarget('workspace/a.md', 'a.md')).toThrow('没有变化');
    expect(() =>
      renameTarget('workspace/a.md', `${'文'.repeat(60)}.md`),
    ).toThrow('文件名过长');
  });
});

describe('renameFile and deleteEntry', () => {
  it('renames a file and rejects a collision', async () => {
    const {workspace, files} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/b.md': 'b',
    });
    await expect(renameFile(workspace, 'workspace/a.md', 'c.md')).resolves.toBe(
      'workspace/c.md',
    );
    expect(files.get('workspace/c.md')).toBe('a');
    await expect(
      renameFile(workspace, 'workspace/c.md', 'b.md'),
    ).rejects.toThrow('已存在');
  });

  it('deletes a file or a directory recursively', async () => {
    const {workspace, files} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/dir/b.md': 'b',
      'workspace/dir/c.md': 'c',
    });
    await expect(
      deleteEntry(workspace, 'workspace/a.md', false),
    ).resolves.toEqual({count: 1});
    await expect(
      deleteEntry(workspace, 'workspace/dir', false),
    ).rejects.toThrow('recursive');
    await expect(
      deleteEntry(workspace, 'workspace/dir', true),
    ).resolves.toEqual({count: 2});
    expect([...files.keys()]).toEqual([]);
  });
});
