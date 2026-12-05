import {fileStorage} from '../../src/adapters/files/fileStorage';
import {loadSkills} from '../../src/features/extensions/skillCatalog';

jest.mock('../../src/adapters/files/fileStorage', () => ({
  fileStorage: {keys: jest.fn(), read: jest.fn()},
}));

const manifest = (name: string, enabled = true): string =>
  `---\nname: ${name}\ndescription: ${name} 描述\nenabled: ${enabled}\n---\n# ${name}\n`;

function stored(records: Record<string, string | undefined>) {
  jest.mocked(fileStorage.keys).mockResolvedValue(Object.keys(records));
  jest.mocked(fileStorage.read).mockImplementation(async path => records[path]);
}

describe('loadSkills', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('loads valid manifests and skips files that are not Skill manifests', async () => {
    stored({
      'skills/zeta/SKILL.md': manifest('zeta'),
      'skills/alpha/SKILL.md': manifest('alpha', false),
      'skills/alpha/refs/a.md': '参考',
      'workspace/notes.md': '# 笔记',
      'skills/loose.md': '未在目录内',
    });

    await expect(loadSkills()).resolves.toEqual([
      {name: 'alpha', description: 'alpha 描述', enabled: false},
      {name: 'zeta', description: 'zeta 描述', enabled: true},
    ]);
    expect(fileStorage.read).toHaveBeenCalledTimes(2);
  });

  it('skips invalid manifests and name mismatches', async () => {
    stored({
      'skills/broken/SKILL.md': '---\nname: broken\n---\n# 正文',
      'skills/mismatch/SKILL.md': manifest('other'),
      'skills/good/SKILL.md': manifest('good'),
    });

    await expect(loadSkills()).resolves.toEqual([
      {name: 'good', description: 'good 描述', enabled: true},
    ]);
  });

  it('treats a missing manifest as absent', async () => {
    stored({'skills/gone/SKILL.md': undefined});

    await expect(loadSkills()).resolves.toEqual([]);
  });
});
