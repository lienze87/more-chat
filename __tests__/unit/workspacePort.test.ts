import {moveLocalSource} from '../../src/features/reading/localSources';
import type {Skill} from '../../src/domain/skills/types';
import {listSkillPaths} from '../../src/adapters/files/skillFiles';
import {
  createWorkspacePort,
  enabledSkillPaths,
} from '../../src/features/extensions/workspacePort';

jest.mock('../../src/adapters/files/fileStorage', () => ({
  fileStorage: {
    keys: jest.fn(),
    read: jest.fn(),
    write: jest.fn(),
    remove: jest.fn(),
    rename: jest.fn(),
    stat: jest.fn(),
  },
}));

jest.mock('../../src/adapters/files/skillFiles', () => ({
  listSkillPaths: jest.fn(),
}));

jest.mock('../../src/features/reading/localSources', () => ({
  moveLocalSource: jest.fn(),
}));

const skills: Skill[] = [
  {name: 'alpha', description: '启用', enabled: true},
  {name: 'beta', description: '停用', enabled: false},
];

const stored = [
  'skills/alpha/SKILL.md',
  'skills/alpha/refs/a.md',
  'skills/beta/SKILL.md',
  'skills/broken/notes.md',
];

describe('createWorkspacePort', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listSkillPaths).mockResolvedValue(stored);
  });

  it('lists every skill file by default and only enabled skills for tools', async () => {
    await expect(createWorkspacePort().listSkillPaths()).resolves.toEqual(
      stored,
    );
    await expect(
      createWorkspacePort({
        listSkillPaths: enabledSkillPaths(() => skills),
      }).listSkillPaths(),
    ).resolves.toEqual(['skills/alpha/SKILL.md', 'skills/alpha/refs/a.md']);
  });

  it('refreshes the catalog only when a manifest changes', async () => {
    const onSkillChanged = jest.fn(async () => undefined);
    const port = createWorkspacePort({onSkillChanged});

    await port.write('workspace/notes.md', 'x');
    await port.write('skills/alpha/refs/a.md', 'x');
    expect(onSkillChanged).not.toHaveBeenCalled();

    await port.write('skills/alpha/SKILL.md', 'x');
    expect(onSkillChanged).toHaveBeenCalledTimes(1);

    await port.rename(
      'skills/alpha/refs/a.md',
      'skills/alpha/refs/b.md',
      false,
    );
    expect(onSkillChanged).toHaveBeenCalledTimes(1);

    expect(moveLocalSource).toHaveBeenCalledWith(
      'skills/alpha/refs/a.md',
      'skills/alpha/refs/b.md',
    );
    await port.remove('skills/beta/SKILL.md');
    expect(moveLocalSource).toHaveBeenCalledWith('skills/beta/SKILL.md');
    expect(onSkillChanged).toHaveBeenCalledTimes(2);
  });

  it('keeps a saved file when the catalog refresh fails', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const port = createWorkspacePort({
      onSkillChanged: async () => {
        throw new Error('刷新失败');
      },
    });

    await expect(
      port.write('skills/alpha/SKILL.md', 'x'),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
