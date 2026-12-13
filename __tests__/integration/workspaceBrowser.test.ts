import {FILE_BROWSER_LIMITS, FILE_LIMITS} from '../../src/config/appConfig';
import {
  DeleteScopeChangedError,
  deletePath,
  planDeletion,
} from '../../src/features/extensions/fileOperations';
import {FileToolError} from '../../src/features/extensions/fileToolError';
import {
  browseDirectory,
  parentDirectory,
  renameFile,
  renameTarget,
  searchAppFiles,
} from '../../src/features/files/workspaceBrowser';
import {createTestWorkspace} from '../support/fileWorkspace';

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

  it('sorts all entries before truncating and stats only visible files', async () => {
    const limit = FILE_BROWSER_LIMITS.maxEntries;
    const files = Object.fromEntries(
      Array.from({length: limit}, (_, index) => [
        `workspace/f${String(index).padStart(3, '0')}.md`,
        'x',
      ]),
    );
    files['workspace/z-folder/file.md'] = 'inside';
    const {workspace} = createTestWorkspace(files);
    const list = jest.spyOn(workspace, 'listWorkspacePaths');
    const stat = jest.spyOn(workspace, 'stat');
    const result = await browseDirectory(workspace, 'workspace');
    expect(result.total).toBe(limit + 1);
    expect(result.entries).toHaveLength(limit);
    expect(result.entries[0]).toMatchObject({
      path: 'workspace/z-folder',
      type: 'directory',
    });
    expect(result.truncated).toBe(true);
    expect(list).toHaveBeenCalledTimes(1);
    expect(stat).toHaveBeenCalledTimes(limit - 1);
    expect(stat).not.toHaveBeenCalledWith(`workspace/f${limit - 1}.md`);
  });

  it('lists the skill and workspace roots at the app root', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/a.md': 'a',
      'skills/notes/SKILL.md': 'b',
    });
    const result = await browseDirectory(workspace, '.');
    expect(result.entries).toEqual([
      {path: 'skills', name: 'skills', type: 'directory'},
      {path: 'workspace', name: 'workspace', type: 'directory'},
    ]);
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

describe('searchAppFiles', () => {
  it('matches file names case-insensitively across roots', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/reports/Weekly.md': 'a',
      'workspace/reports/notes.txt': 'b',
      'workspace/other.md': 'c',
      'skills/notes/SKILL.md': 'd',
    });
    const result = await searchAppFiles(workspace, 'WEEKLY');
    expect(result.total).toBe(1);
    expect(result.entries[0]).toMatchObject({
      path: 'workspace/reports/Weekly.md',
      kind: 'markdown',
    });
    const skill = await searchAppFiles(workspace, 'skill.md');
    expect(skill.entries).toEqual([
      {
        path: 'skills/notes/SKILL.md',
        name: 'SKILL.md',
        type: 'file',
        kind: 'markdown',
      },
    ]);
  });

  it('returns an empty result for a blank query', async () => {
    const {workspace} = createTestWorkspace({'workspace/a.md': 'a'});
    await expect(searchAppFiles(workspace, '   ')).resolves.toEqual({
      entries: [],
      total: 0,
      truncated: false,
    });
  });

  it('matches skill directory names instead of path segments', async () => {
    const {workspace} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/reports/weekly.md': 'b',
      'skills/notes/SKILL.md': 'c',
    });
    await expect(searchAppFiles(workspace, 'workspace')).resolves.toMatchObject(
      {total: 0},
    );
    await expect(searchAppFiles(workspace, 'reports')).resolves.toMatchObject({
      total: 0,
    });
    await expect(searchAppFiles(workspace, 'skills')).resolves.toMatchObject({
      total: 0,
    });
    await expect(searchAppFiles(workspace, 'notes')).resolves.toMatchObject({
      total: 1,
      entries: [{path: 'skills/notes', name: 'notes', type: 'directory'}],
    });
  });
});

describe('parentDirectory', () => {
  it('stops at the app root for top-level folders', () => {
    expect(parentDirectory('skills')).toBe('.');
    expect(parentDirectory('workspace')).toBe('.');
    expect(parentDirectory('.')).toBe('.');
    expect(parentDirectory('workspace/reports')).toBe('workspace');
    expect(parentDirectory('skills/notes/refs')).toBe('skills/notes');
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

  it('accepts long names within the UTF-8 budget for the full path', () => {
    const parent = 'workspace/dir/';
    const budget = FILE_LIMITS.maxPathBytes - parent.length;
    const ascii = 'a'.repeat(budget);
    const unicode =
      '中'.repeat(Math.floor(budget / 3)) + 'a'.repeat(budget % 3);
    expect(renameTarget(`${parent}old.md`, ascii)).toBe(parent + ascii);
    expect(renameTarget(`${parent}old.md`, unicode)).toBe(parent + unicode);
    expect(() => renameTarget(`${parent}old.md`, unicode + 'a')).toThrow(
      '文件名过长',
    );
  });

  it('rejects the unchanged name and an overlong path', () => {
    expect(() => renameTarget('workspace/a.md', 'a.md')).toThrow('没有变化');
    expect(() =>
      renameTarget('workspace/a.md', `${'文'.repeat(60)}.md`),
    ).toThrow('文件名过长');
  });
});

describe('renameFile', () => {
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
});

describe('confirmed workspace deletion', () => {
  const target = {path: 'workspace/dir', recursive: true};

  it('deletes the confirmed files when the scope is unchanged', async () => {
    const {workspace, files} = createTestWorkspace({
      'workspace/a.md': 'a',
      'workspace/dir/b.md': 'b',
      'workspace/dir/c.md': 'c',
    });
    const signal = new AbortController().signal;
    const confirmed = await planDeletion(target, workspace);
    expect(confirmed).toEqual(['workspace/dir/b.md', 'workspace/dir/c.md']);
    await expect(
      deletePath(target, workspace, signal, confirmed),
    ).resolves.toMatchObject({count: 2});
    const file = {path: 'workspace/a.md', recursive: false};
    const confirmedFile = await planDeletion(file, workspace);
    await expect(
      deletePath(file, workspace, signal, confirmedFile),
    ).resolves.toMatchObject({count: 1});
    expect(files.size).toBe(0);
  });

  it.each([false, true])(
    'requires another confirmation when paths change (same count: %s)',
    async sameCount => {
      const {workspace, files} = createTestWorkspace({
        'workspace/dir/b.md': 'b',
        'workspace/dir/c.md': 'c',
      });
      const confirmed = await planDeletion(target, workspace);
      await workspace.write('workspace/dir/new.md', 'new');
      if (sameCount) {
        await workspace.remove('workspace/dir/b.md');
      }
      const remaining = [...files.keys()];
      const signal = new AbortController().signal;

      await expect(
        deletePath(target, workspace, signal, confirmed),
      ).rejects.toBeInstanceOf(DeleteScopeChangedError);
      expect([...files.keys()]).toEqual(remaining);

      const refreshed = await planDeletion(target, workspace);
      await expect(
        deletePath(target, workspace, signal, refreshed),
      ).resolves.toMatchObject({count: remaining.length});
      expect(files.size).toBe(0);
    },
  );
});
