import {toByteArray} from 'base64-js';
import {strToU8} from 'fflate';
import {
  APP_ROOT,
  FILE_LIMITS,
  SKILLS_ROOT,
  WORKSPACE_ROOT as WORKSPACE,
} from '../../config/appConfig';
import {
  matchFilePattern,
  searchFileText,
  type SearchCursor,
} from './fileSearch';
import {
  imageMimeType,
  isTextPath,
  localPath,
  relativePath,
  skillPathParts,
} from './filePaths';
import {FileToolError} from './fileToolError';
import {
  SKILL_MANIFEST,
  SKILL_NAME_RULE,
  SkillFormatError,
  isSkillName,
  parseSkillManifest,
} from './skillFile';

interface FileStat {
  size: number;
  mtime?: number;
}

export interface FileToolWorkspace {
  listWorkspacePaths: () => Promise<string[]>;
  /** skills/ 下的文件路径，按调用方的访问级别过滤。 */
  listSkillPaths: () => Promise<string[]>;
  read: (path: string) => Promise<string | undefined>;
  write: (path: string, content: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  rename: (from: string, to: string, overwrite: boolean) => Promise<void>;
  stat?: (path: string) => Promise<FileStat | undefined>;
}

interface PathPattern {
  path: string;
  pattern: string;
}

function normalizePath(path: string): string {
  try {
    return relativePath(path);
  } catch (error) {
    if (error instanceof Error) {
      throw new FileToolError(error.message);
    }
    throw error;
  }
}

function resolvePath(path: string): string {
  try {
    return localPath(path);
  } catch (error) {
    if (error instanceof Error) {
      throw new FileToolError(error.message);
    }
    throw error;
  }
}

function resolveDirectoryPath(path: string): string {
  return path === APP_ROOT ? path : resolvePath(path.replace(/\/$/, ''));
}

function skillNameError(name: string): FileToolError {
  return new FileToolError(`${SKILL_NAME_RULE}：${name}`);
}

/** 写入与编辑的目标：workspace/ 和 skills/<名称>/ 都可写，清单内容在保存前校验。 */
function writableTextPath(path: string): string {
  const target = textPath(path);
  const skill = skillPathParts(target);
  if (!skill) {
    if (target.startsWith(`${SKILLS_ROOT}/`)) {
      throw new FileToolError('技能目录下只能写入 skills/<名称>/<文件>。');
    }
    return target;
  }
  if (!isSkillName(skill.name)) {
    throw skillNameError(skill.name);
  }
  return target;
}

interface DeleteTargetInfo {
  target: string;
  /** 删除清单文件等于删除整个 Skill，不需要调用方再设置 recursive。 */
  impliedRecursive: boolean;
}

/** 删除目标：允许整个 Skill 目录；删除清单文件等于删除整个 Skill。 */
function deletionTarget(path: string): DeleteTargetInfo {
  const target = resolvePath(path.replace(/\/$/, ''));
  if (target === WORKSPACE || target === SKILLS_ROOT) {
    throw new FileToolError('不能操作根目录（.、workspace/、skills/）。');
  }
  if (!target.startsWith(`${SKILLS_ROOT}/`)) {
    if (!target.startsWith(`${WORKSPACE}/`)) {
      throw new FileToolError('请指定 workspace/ 或 skills/ 下的文件。');
    }
    return {target, impliedRecursive: false};
  }
  const [name, ...parts] = target.slice(SKILLS_ROOT.length + 1).split('/');
  if (!isSkillName(name)) {
    throw skillNameError(name);
  }
  return parts.join('/') === SKILL_MANIFEST
    ? {target: `${SKILLS_ROOT}/${name}`, impliedRecursive: true}
    : {target, impliedRecursive: false};
}

/** 移动目标：两个目录区之间互不移动，清单文件本身不能移动或重命名。 */
function movableTarget(path: string): string {
  const target = resolvePath(path);
  if (target === WORKSPACE || target === SKILLS_ROOT) {
    throw new FileToolError('不能操作根目录（.、workspace/、skills/）。');
  }
  if (!target.startsWith(`${SKILLS_ROOT}/`)) {
    if (!target.startsWith(`${WORKSPACE}/`)) {
      throw new FileToolError('请指定 workspace/ 或 skills/ 下的文件。');
    }
    return target;
  }
  const skill = skillPathParts(target);
  if (!skill) {
    const name = target.slice(SKILLS_ROOT.length + 1);
    throw isSkillName(name)
      ? new FileToolError('暂不支持移动 Skill 目录。')
      : skillNameError(name);
  }
  if (!isSkillName(skill.name)) {
    throw skillNameError(skill.name);
  }
  if (skill.relative === SKILL_MANIFEST) {
    throw new FileToolError('SKILL.md 是 Skill 的清单文件，不能移动或重命名。');
  }
  return target;
}

/** 把 Skill 格式错误翻成可以直接展示的工具错误。 */
function skillFormatError(error: unknown): FileToolError {
  if (error instanceof SkillFormatError) {
    return new FileToolError(`Skill 格式无效：${error.message}`);
  }
  return new FileToolError('Skill 格式无效，请检查 SKILL.md。', {cause: error});
}

async function assertSkillManifest(
  workspace: FileToolWorkspace,
  name: string,
): Promise<void> {
  const path = `${SKILLS_ROOT}/${name}/${SKILL_MANIFEST}`;
  const content = await readValue(workspace, path);
  if (content === undefined) {
    throw new FileToolError(`请先创建 ${path}。`);
  }
  try {
    parseSkillManifest(content, name);
  } catch (error) {
    throw skillFormatError(error);
  }
}

/** 写 skills/ 之前确认格式：清单直接校验，参考文件要求同一 Skill 已有合法清单。 */
async function validateSkillWrite(
  workspace: FileToolWorkspace,
  path: string,
  content: string,
): Promise<void> {
  const skill = skillPathParts(path);
  if (!skill) {
    return;
  }
  if (skill.relative === SKILL_MANIFEST) {
    try {
      parseSkillManifest(content, skill.name);
    } catch (error) {
      throw skillFormatError(error);
    }
    return;
  }
  await assertSkillManifest(workspace, skill.name);
}

function textPath(path: string): string {
  const target = resolvePath(path);
  if (target === WORKSPACE || target === SKILLS_ROOT) {
    throw new FileToolError('请指定具体文件路径，例如 workspace/notes.md。');
  }
  if (!isTextPath(target)) {
    throw new FileToolError(
      '请选择 Markdown、JSON 或其他支持的 UTF-8 文本文件。',
    );
  }
  return target;
}

function checkCancellation(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('工具调用已停止。');
  }
}

/** 工作区文件列表；列表失败统一转成可展示的工具错误。 */
export async function listWorkspaceFiles(workspace: FileToolWorkspace) {
  try {
    return await workspace.listWorkspacePaths();
  } catch (cause) {
    throw new FileToolError('无法检查工作区文件，请重试。', {cause});
  }
}

/** Skill 文件列表；可见范围由端口决定。 */
export async function listSkillFiles(workspace: FileToolWorkspace) {
  try {
    return await workspace.listSkillPaths();
  } catch (cause) {
    throw new FileToolError('无法检查 Skill 文件，请重试。', {cause});
  }
}

/** 按路径所属目录区取文件列表：workspace/ 与 skills/ 互不可见。 */
function pathsUnder(workspace: FileToolWorkspace, path: string) {
  return path.split('/', 1)[0] === SKILLS_ROOT
    ? listSkillFiles(workspace)
    : listWorkspaceFiles(workspace);
}

async function readValue(workspace: FileToolWorkspace, path: string) {
  try {
    return await workspace.read(path);
  } catch (cause) {
    throw new FileToolError(`读取文件失败：${path}`, {cause});
  }
}

async function readExistingFile(
  workspace: FileToolWorkspace,
  path: string,
  signal: AbortSignal,
): Promise<string> {
  checkCancellation(signal);
  const content = await readValue(workspace, path);
  checkCancellation(signal);
  if (content !== undefined) {
    return content;
  }
  const paths = await pathsUnder(workspace, path);
  checkCancellation(signal);
  if (paths.some(file => file.startsWith(`${path}/`))) {
    throw new FileToolError(`目标是目录，无法按文件读取：${path}`);
  }
  throw new FileToolError(`文件不存在：${path}`);
}

export async function listDirectoryChildren(
  path: string,
  workspace: FileToolWorkspace,
) {
  const directory = resolveDirectoryPath(path);
  const prefix = directory === APP_ROOT ? '' : `${directory}/`;
  const paths =
    directory === APP_ROOT
      ? [`${SKILLS_ROOT}/`, `${WORKSPACE}/`]
      : await pathsUnder(workspace, directory);
  const children = new Map<string, 'file' | 'directory'>();
  for (const file of paths) {
    if (file.startsWith(prefix)) {
      const [name, ...rest] = file.slice(prefix.length).split('/');
      children.set(name, rest.length ? 'directory' : 'file');
    }
  }
  if (
    !children.size &&
    ![APP_ROOT, WORKSPACE, SKILLS_ROOT].includes(directory)
  ) {
    throw new FileToolError(`目录不存在：${directory}`);
  }
  return {directory, children: [...children]};
}

export async function listDirectory(
  {path, offset}: {path: string; offset: number},
  workspace: FileToolWorkspace,
) {
  const {directory, children} = await listDirectoryChildren(path, workspace);
  const entries = children.sort(([a], [b]) => a.localeCompare(b));
  if (offset > entries.length) {
    throw new FileToolError(
      `offset 超出目录项，请使用 next_offset：${directory}`,
    );
  }
  const end = offset + FILE_LIMITS.directoryPageItems;
  const page = await Promise.all(
    entries.slice(offset, end).map(async ([name, type]) => {
      if (type === 'directory') {
        return {name, type};
      }
      const target = directory === APP_ROOT ? name : `${directory}/${name}`;
      const metadata = await readEntryMetadata(workspace, target);
      const entry: {
        name: string;
        type: 'file';
        size?: number;
        mtime?: string;
      } = {
        name,
        type,
      };
      if (metadata) {
        entry.size = metadata.size;
        if (metadata.mtime !== undefined) {
          entry.mtime = new Date(metadata.mtime).toISOString();
        }
      }
      return entry;
    }),
  );
  return {
    entries: page,
    total: entries.length,
    next_offset: end < entries.length ? end : null,
  };
}

export async function readEntryMetadata(
  workspace: FileToolWorkspace,
  path: string,
): Promise<FileStat | undefined> {
  try {
    const stat = await workspace.stat?.(path);
    if (!stat) {
      return undefined;
    }
    if (stat.mtime === undefined || !Number.isFinite(stat.mtime)) {
      return {size: stat.size};
    }
    return Number.isNaN(new Date(stat.mtime).getTime()) ? undefined : stat;
  } catch {
    return undefined;
  }
}

async function matchingPaths(
  {path, pattern}: PathPattern,
  workspace: FileToolWorkspace,
) {
  const directory = resolveDirectoryPath(path);
  const matches = matchFilePattern(normalizePath(pattern));
  const prefix = directory === APP_ROOT ? '' : `${directory}/`;
  const scoped =
    directory === APP_ROOT
      ? (await listWorkspaceFiles(workspace)).concat(
          await listSkillFiles(workspace),
        )
      : await pathsUnder(workspace, directory);
  if (![APP_ROOT, WORKSPACE, SKILLS_ROOT].includes(directory)) {
    const directoryPrefix = `${directory}/`;
    if (scoped.includes(directory)) {
      throw new FileToolError(`目标是文件，无法作为目录检索：${directory}`);
    }
    if (!scoped.some(file => file.startsWith(directoryPrefix))) {
      throw new FileToolError(`目录不存在：${directory}`);
    }
  }
  return scoped
    .filter(
      file => file.startsWith(prefix) && matches(file.slice(prefix.length)),
    )
    .sort();
}

export async function findFiles(
  args: PathPattern & {offset: number},
  workspace: FileToolWorkspace,
) {
  const paths = await matchingPaths(args, workspace);
  if (args.offset > paths.length) {
    throw new FileToolError(
      `offset 超出结果数，请使用 next_offset：${args.path}`,
    );
  }
  const end = args.offset + FILE_LIMITS.directoryPageItems;
  return {
    paths: paths.slice(args.offset, end),
    total: paths.length,
    next_offset: end < paths.length ? end : null,
  };
}

type DeleteTarget = {path: string; recursive: boolean};

export class DeleteScopeChangedError extends FileToolError {
  constructor(readonly paths: readonly string[]) {
    super('待删除的文件已变化，请重新确认。');
  }
}

async function deletionPaths(
  workspace: FileToolWorkspace,
  target: string,
): Promise<string[]> {
  const paths = await pathsUnder(workspace, target);
  return paths
    .filter(file => file === target || file.startsWith(`${target}/`))
    .sort();
}

function validateDeletion(
  target: string,
  recursive: boolean,
  affected: readonly string[],
): void {
  if (!affected.length) {
    throw new FileToolError(`文件或目录不存在：${target}`);
  }
  if (!recursive && affected.some(file => file !== target)) {
    throw new FileToolError(
      `目标是目录，删除目录需设置 recursive: true：${target}`,
    );
  }
}

export async function planDeletion(
  {path, recursive}: DeleteTarget,
  workspace: FileToolWorkspace,
): Promise<readonly string[]> {
  const {target, impliedRecursive} = deletionTarget(path.replace(/\/$/, ''));
  const affected = await deletionPaths(workspace, target);
  validateDeletion(target, recursive || impliedRecursive, affected);
  return affected;
}

export async function deletePath(
  {path, recursive}: DeleteTarget,
  workspace: FileToolWorkspace,
  signal: AbortSignal,
  confirmedPaths?: readonly string[],
) {
  const {target, impliedRecursive} = deletionTarget(path.replace(/\/$/, ''));
  return runMutation(signal, async () => {
    const affected = await deletionPaths(workspace, target);
    checkCancellation(signal);
    validateDeletion(target, recursive || impliedRecursive, affected);
    if (
      confirmedPaths &&
      (affected.length !== confirmedPaths.length ||
        affected.some((file, index) => file !== confirmedPaths[index]))
    ) {
      throw new DeleteScopeChangedError(affected);
    }
    const deleted: string[] = [];
    for (const file of affected) {
      checkCancellation(signal);
      try {
        await workspace.remove(file);
      } catch (cause) {
        throw new FileToolError(
          `删除文件失败：${file}。已删除：${deleted.length ? deleted.join('、') : '无'}`,
          {cause},
        );
      }
      deleted.push(file);
    }
    return {deleted, count: deleted.length};
  });
}

export async function movePath(
  {from, to, overwrite}: {from: string; to: string; overwrite: boolean},
  workspace: FileToolWorkspace,
  signal: AbortSignal,
) {
  const source = movableTarget(from);
  const target = movableTarget(to);
  if (source === target) {
    throw new FileToolError('源路径和目标路径相同。');
  }
  const skills = source.startsWith(`${SKILLS_ROOT}/`);
  if (skills !== target.startsWith(`${SKILLS_ROOT}/`)) {
    throw new FileToolError('不能在工作区与技能目录之间移动文件。');
  }
  return runMutation(signal, async () => {
    const paths = await pathsUnder(workspace, source);
    checkCancellation(signal);
    if (!paths.includes(source)) {
      if (paths.some(file => file.startsWith(`${source}/`))) {
        throw new FileToolError(`源路径是目录，暂不支持移动目录：${source}`);
      }
      throw new FileToolError(`源文件不存在：${source}`);
    }
    if (
      paths.some(
        file => file.startsWith(`${target}/`) || target.startsWith(`${file}/`),
      )
    ) {
      throw new FileToolError(`目标与已有文件或目录冲突：${target}`);
    }
    if (paths.includes(target) && !overwrite) {
      throw new FileToolError(
        `目标文件已存在，请设置 overwrite: true：${target}`,
      );
    }
    const targetSkill = skillPathParts(target);
    if (targetSkill) {
      await assertSkillManifest(workspace, targetSkill.name);
    }
    try {
      await workspace.rename(source, target, overwrite);
    } catch (cause) {
      throw new FileToolError(`移动文件失败：${source} → ${target}`, {cause});
    }
    checkCancellation(signal);
    return {from: source, to: target};
  });
}

export async function searchText(
  args: PathPattern & {
    query: string;
    cursor: SearchCursor;
    case_sensitive?: boolean;
  },
  workspace: FileToolWorkspace,
  signal: AbortSignal,
) {
  const paths = (await matchingPaths(args, workspace)).filter(isTextPath);
  return searchFileText({
    paths,
    query: args.query,
    cursor: args.cursor,
    caseSensitive: args.case_sensitive ?? true,
    read: async path => {
      const content = await readValue(workspace, path);
      return content?.includes('\0') ? undefined : content;
    },
    signal,
  });
}

function requireText(content: string, path: string): string {
  if (content.includes('\0')) {
    throw new FileToolError(`目标疑似二进制文件，无法按文本处理：${path}`);
  }
  return content;
}

function readTail(
  content: string,
  count: number,
  path: string,
): {
  content: string;
  start_line: number;
  end_line: number;
  next_offset: null;
} {
  if (!content) {
    return {content: '', start_line: 0, end_line: 0, next_offset: null};
  }
  const starts = [0];
  const newline = /\r\n|[\r\n]/g;
  while (newline.exec(content)) {
    starts.push(newline.lastIndex);
  }
  const total = Math.max(
    1,
    starts.length - (content.endsWith('\n') || content.endsWith('\r') ? 1 : 0),
  );
  const startLine = Math.max(0, total - count);
  const start = starts[startLine] ?? 0;
  const end = total < starts.length ? starts[total] : content.length;
  const tail = content.slice(start, end);
  if (tail.length > FILE_LIMITS.textPageChars) {
    throw new FileToolError(
      `tail_lines 结果超过单页字符上限，请减小 tail_lines：${path}`,
    );
  }
  return {
    content: tail,
    start_line: startLine + 1,
    end_line: total,
    next_offset: null,
  };
}

export async function readTextFile(
  {
    path,
    offset,
    tail_lines,
  }: {path: string; offset: number; tail_lines?: number},
  workspace: FileToolWorkspace,
  signal: AbortSignal,
) {
  const target = textPath(path);
  const content = requireText(
    await readExistingFile(workspace, target, signal),
    target,
  );
  if (tail_lines !== undefined) {
    return readTail(content, tail_lines, target);
  }
  if (offset > content.length) {
    throw new FileToolError(
      `offset 超出文件长度，请使用 next_offset：${target}`,
    );
  }
  let end = Math.min(offset + FILE_LIMITS.textPageChars, content.length);
  const lastUnit = content.charCodeAt(end - 1);
  if (end < content.length && lastUnit >= 0xd800 && lastUnit <= 0xdbff) {
    end -= 1;
  }
  return {
    content: content.slice(offset, end),
    next_offset: end < content.length ? end : null,
  };
}

function checkWriteContent(content: string): number {
  if (content.includes('\0')) {
    throw new FileToolError('文本内容包含 NUL 字符，无法保存。');
  }
  const bytes = strToU8(content).length;
  if (bytes > FILE_LIMITS.maxWriteTextBytes) {
    throw new FileToolError(
      `文本文件最多为 ${FILE_LIMITS.maxWriteTextBytes / 1024} KB。`,
    );
  }
  return bytes;
}

// 应用内文件串行写入，因为父子路径也可能互相冲突。
let pendingMutation = Promise.resolve();
function runMutation<T>(signal: AbortSignal, operation: () => Promise<T>) {
  const run = pendingMutation.then(() => {
    checkCancellation(signal);
    return operation();
  });
  pendingMutation = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function saveText(
  workspace: FileToolWorkspace,
  path: string,
  content: string,
  signal: AbortSignal,
) {
  checkCancellation(signal);
  try {
    await workspace.write(path, content);
  } catch (cause) {
    throw new FileToolError(`写入文件失败：${path}。请检查文件状态后再试。`, {
      cause,
    });
  }
}

export async function writeTextFile(
  {
    path,
    content,
    overwrite,
  }: {path: string; content: string; overwrite: boolean},
  workspace: FileToolWorkspace,
  signal: AbortSignal,
  maxBytes = Number.POSITIVE_INFINITY,
) {
  const target = writableTextPath(path);
  const bytes = checkWriteContent(content);
  return runMutation(signal, async () => {
    const paths = await pathsUnder(workspace, target);
    checkCancellation(signal);
    if (
      paths.some(
        file => file.startsWith(`${target}/`) || target.startsWith(`${file}/`),
      )
    ) {
      throw new FileToolError(`路径与已有文件或目录冲突：${target}`);
    }
    const original = await readValue(workspace, target);
    checkCancellation(signal);
    if (original !== undefined && !overwrite) {
      throw new FileToolError(
        `文件已存在，请使用 edit_file 或将 overwrite 设为 true：${target}`,
      );
    }
    if (original === content) {
      return {path: target, changed: false, bytes};
    }
    if (bytes > maxBytes) {
      throw new FileToolError(
        `本次脚本写入总量将超过 ${FILE_LIMITS.maxWriteBytesPerScript / 1024} KB 上限，请分次执行。`,
      );
    }
    await validateSkillWrite(workspace, target, content);
    checkCancellation(signal);
    await saveText(workspace, target, content, signal);
    return {path: target, changed: true, bytes};
  });
}

function replaceText(
  content: string,
  oldText: string,
  newText: string,
  all: boolean,
): {content: string; replaced: number} {
  if (!oldText) {
    throw new FileToolError('old_text 不能为空。');
  }
  const hasCrLf = content.includes('\r\n');
  const hasLf = content.replaceAll('\r\n', '').includes('\n');
  const lineEnding = hasCrLf === hasLf ? undefined : hasCrLf ? '\r\n' : '\n';
  let search = oldText;
  let index = content.indexOf(search);
  if (index < 0 && lineEnding) {
    search = search.replace(/\r\n|\n/g, lineEnding);
    index = content.indexOf(search);
  }
  if (index < 0) {
    throw new FileToolError('old_text 未在文件中找到，请重新读取后再试。');
  }
  if (!all && content.indexOf(search, index + 1) >= 0) {
    throw new FileToolError(
      'old_text 在文件中匹配多处，请提供更精确的唯一文本片段，或设置 all: true。',
    );
  }
  const replacement = lineEnding
    ? newText.replace(/\r\n|\n/g, lineEnding)
    : newText;
  const occurrences = content.split(search).length - 1;
  return {
    content: all
      ? content.split(search).join(replacement)
      : content.slice(0, index) +
        replacement +
        content.slice(index + search.length),
    replaced: occurrences,
  };
}

export async function editTextFile(
  {
    path,
    old_text,
    new_text,
    all = false,
  }: {path: string; old_text: string; new_text: string; all?: boolean},
  workspace: FileToolWorkspace,
  signal: AbortSignal,
) {
  const target = writableTextPath(path);
  return runMutation(signal, async () => {
    const original = requireText(
      await readExistingFile(workspace, target, signal),
      target,
    );
    const result = replaceText(original, old_text, new_text, all);
    if (result.content === original) {
      return {path: target, changed: false, replaced: result.replaced};
    }
    checkWriteContent(result.content);
    await validateSkillWrite(workspace, target, result.content);
    checkCancellation(signal);
    await saveText(workspace, target, result.content, signal);
    return {path: target, changed: true, replaced: result.replaced};
  });
}

function hasImageSignature(base64: string, mime: string): boolean {
  const head = base64.slice(0, 16);
  if (!head || base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(head)) {
    return false;
  }
  const bytes = toByteArray(head);
  const signature = String.fromCharCode(...bytes);
  switch (mime) {
    case 'image/png':
      return signature.startsWith('\x89PNG\r\n\x1a\n');
    case 'image/jpeg':
      return signature.startsWith('\xff\xd8\xff');
    case 'image/gif':
      return /^GIF8[79]a/.test(signature);
    case 'image/webp':
      return signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP';
    default:
      return false;
  }
}

export async function readImageFile(
  {path}: {path: string},
  workspace: FileToolWorkspace,
  signal: AbortSignal,
  budget: {remainingChars: number},
) {
  const target = resolvePath(path);
  const mime = imageMimeType(target);
  if (!mime) {
    throw new FileToolError('请选择 PNG、JPEG、GIF 或 WebP 图片。');
  }
  const content = await readExistingFile(workspace, target, signal);
  if (content.length > budget.remainingChars) {
    throw new FileToolError('本轮对话读取的图片已达到大小上限。');
  }
  if (!hasImageSignature(content, mime)) {
    throw new FileToolError(
      `图片内容与文件扩展名不匹配或文件已损坏：${target}`,
    );
  }
  budget.remainingChars -= content.length;
  return {path: target, mime, content};
}
