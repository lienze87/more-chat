import type {Skill} from '../../src/domain/skills/types';
import {listSkillPaths} from '../../src/adapters/files/skillFiles';
import {createWorkspacePort} from '../../src/features/extensions/workspacePort';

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

  it('shows every skill to the file page and only enabled skills to tools', async () => {
    await expect(
      createWorkspacePort(() => skills, {skillAccess: 'all'}).listSkillPaths(),
    ).resolves.toEqual(stored);

    await expect(
      createWorkspacePort(() => skills, {
        skillAccess: 'enabled',
      }).listSkillPaths(),
    ).resolves.toEqual(['skills/alpha/SKILL.md', 'skills/alpha/refs/a.md']);
  });

  it('refreshes the catalog only when a skill file changes', async () => {
    const onSkillChanged = jest.fn(async () => undefined);
    const port = createWorkspacePort(() => skills, {onSkillChanged});

    await port.write('workspace/notes.md', 'x');
    expect(onSkillChanged).not.toHaveBeenCalled();

    await port.write('skills/alpha/refs/a.md', 'x');
    expect(onSkillChanged).toHaveBeenCalledTimes(1);

    await port.remove('skills/alpha/refs/a.md');
    await port.rename(
      'skills/alpha/refs/a.md',
      'skills/alpha/refs/b.md',
      false,
    );
    expect(onSkillChanged).toHaveBeenCalledTimes(3);
  });
});
