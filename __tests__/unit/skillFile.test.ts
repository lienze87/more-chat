import {
  SkillFormatError,
  isSkillManifestPath,
  isSkillName,
  parseSkillManifest,
} from '../../src/features/extensions/skillFile';

const manifest = (frontmatter: string, body = '# 正文'): string =>
  `---\n${frontmatter}\n---\n${body}\n`;

describe('parseSkillManifest', () => {
  it('reads the frontmatter and defaults enabled to true', () => {
    expect(
      parseSkillManifest(
        manifest('name: notes\ndescription: >-\n  整理笔记。'),
        'notes',
      ),
    ).toEqual({
      name: 'notes',
      description: '整理笔记。',
      enabled: true,
      body: '# 正文',
    });
  });

  it('accepts CRLF, BOM and an explicit enabled flag', () => {
    const raw =
      '\uFEFF---\r\nname: notes\r\ndescription: 整理笔记\r\nenabled: false\r\n---\r\n# 正文\r\n';
    expect(parseSkillManifest(raw, 'notes')).toMatchObject({
      name: 'notes',
      enabled: false,
      body: '# 正文',
    });
  });

  it('requires a frontmatter block and a mapping', () => {
    expect(() => parseSkillManifest('# 正文')).toThrow(SkillFormatError);
    expect(() => parseSkillManifest('# 正文')).toThrow('frontmatter');
    expect(() => parseSkillManifest(manifest('- name: notes'))).toThrow(
      '键值对象',
    );
    expect(() => parseSkillManifest(manifest('name: [unclosed'))).toThrow(
      'YAML',
    );
  });

  it('validates the name and the directory name', () => {
    expect(() =>
      parseSkillManifest(manifest('name: Notes\ndescription: 描述')),
    ).toThrow('Skill 名称');
    expect(() =>
      parseSkillManifest(manifest('name: notes\ndescription: 描述'), 'other'),
    ).toThrow('目录名一致');
    expect(() => parseSkillManifest(manifest('description: 描述'))).toThrow(
      'Skill 名称',
    );
  });

  it('requires a non-empty description and body', () => {
    expect(() =>
      parseSkillManifest(manifest('name: notes\ndescription: "  "')),
    ).toThrow('description');
    expect(() =>
      parseSkillManifest(manifest('name: notes\ndescription: 描述', '')),
    ).toThrow('正文');
  });

  it('rejects unknown fields and a non-boolean enabled', () => {
    expect(() =>
      parseSkillManifest(
        manifest('name: notes\ndescription: 描述\nlicense: MIT'),
      ),
    ).toThrow('不支持的字段：license');
    expect(() =>
      parseSkillManifest(
        manifest('name: notes\ndescription: 描述\nenabled: "yes"'),
      ),
    ).toThrow('true 或 false');
  });
});

describe('skill path helpers', () => {
  it('recognises skill names and manifest paths', () => {
    expect(isSkillName('notes-helper')).toBe(true);
    expect(isSkillName('notes_helper')).toBe(false);
    expect(isSkillName('Notes')).toBe(false);
    expect(isSkillManifestPath('skills/notes/SKILL.md')).toBe(true);
    expect(isSkillManifestPath('skills/notes/refs/SKILL.md')).toBe(false);
    expect(isSkillManifestPath('workspace/SKILL.md')).toBe(false);
  });
});
