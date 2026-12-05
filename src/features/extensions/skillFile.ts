import {parse as parseYaml} from 'yaml';
import {SKILL_LIMITS} from '../../config/appConfig';
import {skillPathParts} from './filePaths';

export const SKILL_MANIFEST = 'SKILL.md';

/** SKILL.md 是 Skill 的唯一事实来源；格式错误的清单不会进入 Skill 目录。 */
export interface SkillManifest {
  name: string;
  description: string;
  enabled: boolean;
  body: string;
}

export const SKILL_NAME_RULE = `Skill 名称须为 1–${SKILL_LIMITS.maxNameLength} 位小写字母、数字或连字符`;

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRONTMATTER_PATTERN = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const ALLOWED_KEYS = new Set(['name', 'description', 'enabled']);

/** 可以直接展示给用户的 Skill 格式错误。 */
export class SkillFormatError extends Error {}

export function isSkillName(value: string): boolean {
  return value.length <= SKILL_LIMITS.maxNameLength && NAME_PATTERN.test(value);
}

/** `skills/<名称>/SKILL.md` 是该 Skill 的清单文件。 */
export function isSkillManifestPath(path: string): boolean {
  return skillPathParts(path)?.relative === SKILL_MANIFEST;
}

/**
 * 解析并校验 SKILL.md：YAML frontmatter 只有 name/description/enabled，
 * name 必须与目录名一致，正文不能为空。
 */
export function parseSkillManifest(
  raw: string,
  expectedName?: string,
): SkillManifest {
  const text = raw.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  const frontmatter = FRONTMATTER_PATTERN.exec(text);
  if (!frontmatter) {
    throw new SkillFormatError('SKILL.md 需要以 YAML frontmatter（---）开头。');
  }
  let metadata: unknown;
  try {
    metadata = parseYaml(frontmatter[1], {maxAliasCount: 0});
  } catch {
    throw new SkillFormatError('SKILL.md 的 frontmatter 不是有效的 YAML。');
  }
  if (
    typeof metadata !== 'object' ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    throw new SkillFormatError('SKILL.md 的 frontmatter 需要是键值对象。');
  }
  const record = metadata as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter(key => !ALLOWED_KEYS.has(key));
  if (unknownKeys.length) {
    throw new SkillFormatError(
      `SKILL.md 的 frontmatter 包含不支持的字段：${unknownKeys.join('、')}。`,
    );
  }
  const {name, description} = record;
  if (typeof name !== 'string' || !isSkillName(name)) {
    throw new SkillFormatError(`${SKILL_NAME_RULE}。`);
  }
  if (expectedName !== undefined && name !== expectedName) {
    throw new SkillFormatError(
      `frontmatter 的 name 必须与目录名一致：${expectedName}。`,
    );
  }
  if (
    typeof description !== 'string' ||
    !description.trim() ||
    description.length > SKILL_LIMITS.maxDescriptionLength
  ) {
    throw new SkillFormatError(
      `需要 1–${SKILL_LIMITS.maxDescriptionLength} 字符的 description。`,
    );
  }
  const enabled = record.enabled ?? true;
  if (typeof enabled !== 'boolean') {
    throw new SkillFormatError('enabled 需要是 true 或 false。');
  }
  const body = text.slice(frontmatter[0].length).trim();
  if (!body) {
    throw new SkillFormatError('SKILL.md 需要非空的正文。');
  }
  return {name, description: description.trim(), enabled, body};
}
