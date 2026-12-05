import type {Skill} from '../../src/domain/skills/types';
import {loadSkills} from '../../src/features/extensions/skillCatalog';
import {useSkillsStore} from '../../src/features/extensions/skillsStore';

jest.mock('../../src/features/extensions/skillCatalog', () => ({
  loadSkills: jest.fn(),
}));

const skill = (name: string, overrides: Partial<Skill> = {}): Skill => ({
  name,
  description: `${name} 描述`,
  enabled: true,
  ...overrides,
});

describe('useSkillsStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSkillsStore.setState({skills: []});
  });

  it('hydrates the catalog from loadSkills', async () => {
    jest.mocked(loadSkills).mockResolvedValue([skill('zeta'), skill('alpha')]);

    await useSkillsStore.getState().hydrate();

    expect(useSkillsStore.getState().skills.map(item => item.name)).toEqual([
      'zeta',
      'alpha',
    ]);
  });

  it('keeps the previous catalog when hydration fails', async () => {
    useSkillsStore.setState({skills: [skill('stale')]});
    jest.mocked(loadSkills).mockRejectedValue(new Error('disk'));

    await useSkillsStore.getState().hydrate();

    expect(useSkillsStore.getState().skills.map(item => item.name)).toEqual([
      'stale',
    ]);
  });

  it('returns the refreshed catalog and keeps the old one on failure', async () => {
    jest
      .mocked(loadSkills)
      .mockResolvedValue([skill('notes', {enabled: false})]);

    await expect(useSkillsStore.getState().refresh()).resolves.toEqual([
      skill('notes', {enabled: false}),
    ]);
    expect(useSkillsStore.getState().skills).toEqual([
      skill('notes', {enabled: false}),
    ]);

    jest.mocked(loadSkills).mockRejectedValue(new Error('disk'));
    await expect(useSkillsStore.getState().refresh()).resolves.toEqual([
      skill('notes', {enabled: false}),
    ]);
    expect(useSkillsStore.getState().skills).toEqual([
      skill('notes', {enabled: false}),
    ]);
  });
});
