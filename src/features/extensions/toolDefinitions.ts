import {z} from 'zod';
import type {WebToolsClient} from '../../adapters/api/webTools';
import {
  ASK_USER_LIMITS,
  FILE_LIMITS,
  FILE_SEARCH_LIMITS,
  JAVASCRIPT_LIMITS,
  WEB_TOOL_LIMITS,
  WRITE_TOOL_INPUT_LIMIT,
} from '../../config/appConfig';
import type {WebToolName} from '../../domain/chat/capabilities';
import {askUserSchema, requestUserAnswer, toAskUserPrompt} from './askUser';
import {
  deletePath,
  editTextFile,
  findFiles,
  listDirectory,
  movePath,
  readImageFile,
  readTextFile,
  searchText,
  writeTextFile,
  type FileToolWorkspace,
} from './fileOperations';

export interface ClientToolContext {
  signal: AbortSignal;
  /** 当前客户端工具调用 id，用于把异步提问与消息里的卡片对应起来。 */
  callId: string;
  workspace: FileToolWorkspace;
  script?: {writeCount: number; writeBytes: number; savedPaths: string[]};
  imageBudget: {remainingChars: number};
  /** 当前运行绑定的 Search / Fetch 客户端；设置关闭时不注入。 */
  web?: WebToolsClient;
  runScript: (code: string, signal: AbortSignal) => Promise<string>;
}

interface ClientToolResult {
  text: string;
  imageUrl?: string;
}

export interface ClientToolDefinition<Schema extends z.ZodType = z.ZodType> {
  description: string;
  parameters: Schema;
  execute(
    args: z.output<Schema>,
    context: ClientToolContext,
  ): Promise<ClientToolResult>;
  /** 仅当设置页开启对应网页工具时注册。 */
  feature?: WebToolName;
  programmatic?: boolean;
  inputLimit?: number;
  requiresImages?: boolean;
}

const stringParam = z.string({error: '必须是字符串。'});
const nonEmptyPath = stringParam.min(1, '不能为空。');
const pathParam = nonEmptyPath.describe(
  '以 workspace/ 或 skills/<名称>/ 开头的路径，例如 workspace/notes.md 或 skills/notes/SKILL.md',
);
const skillPathParam = nonEmptyPath.describe(
  '完整应用内路径，例如 workspace/notes.md 或 skills/<名称>/文件名',
);
const directory = nonEmptyPath
  .default('.')
  .describe(
    '应用内目录，例如 workspace/、workspace/notes、skills/ 或 skills/<名称>/。默认是应用内根目录（.）',
  );
const offset = z
  .int({error: '必须是非负整数。'})
  .nonnegative({error: '必须是非负整数。'})
  .default(0)
  .describe('从 0 开始，默认 0');
const pattern = stringParam
  .default('**')
  .describe(
    '相对于 path 的文件路径模式。* 匹配一段内任意字符，? 匹配一个字符，独立的 ** 匹配任意层级。默认 **。',
  );

const listDirectorySchema = z.strictObject({path: directory, offset});

async function executeListDirectory(
  args: z.output<typeof listDirectorySchema>,
  {workspace}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await listDirectory(args, workspace))};
}

const listDirectoryDefinition = {
  description: `列出目录的直接子项，返回 {entries, total, next_offset}。path 默认是应用内根目录（.）。文件项含 size（字节）和 mtime（ISO 时间，Web 端无 mtime）。每页最多 ${FILE_LIMITS.directoryPageItems} 项。`,
  parameters: listDirectorySchema,
  execute: executeListDirectory,
  programmatic: true,
} satisfies ClientToolDefinition<typeof listDirectorySchema>;

const findFilesSchema = z.strictObject({path: directory, pattern, offset});

async function executeFindFiles(
  args: z.output<typeof findFilesSchema>,
  {workspace}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await findFiles(args, workspace))};
}

const findFilesDefinition = {
  description: `递归查找匹配路径模式的本地文件，返回 {paths, total, next_offset}，每页最多 ${FILE_LIMITS.directoryPageItems} 项。path 默认是应用内根目录（.）。目录不存在时报错。`,
  parameters: findFilesSchema,
  execute: executeFindFiles,
  programmatic: true,
} satisfies ClientToolDefinition<typeof findFilesSchema>;

const deletePathSchema = z.strictObject({
  path: pathParam,
  recursive: z.boolean().default(false),
});

async function executeDeletePath(
  args: z.output<typeof deletePathSchema>,
  {workspace, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await deletePath(args, workspace, signal))};
}

const deletePathDefinition = {
  description:
    '删除 workspace/ 或 skills/ 下的文件或目录，返回 {deleted, count}。删除目录需设置 recursive: true；删除 skills/<名称>/SKILL.md 会连同参考文件删除整个 Skill，无需 recursive。',
  parameters: deletePathSchema,
  execute: executeDeletePath,
  programmatic: true,
} satisfies ClientToolDefinition<typeof deletePathSchema>;

const movePathSchema = z.strictObject({
  from: pathParam,
  to: pathParam,
  overwrite: z.boolean().default(false),
});

async function executeMovePath(
  args: z.output<typeof movePathSchema>,
  {workspace, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await movePath(args, workspace, signal))};
}

const movePathDefinition = {
  description:
    '移动或重命名 workspace/ 或 skills/ 下的文本文件，返回 {from, to}。目标已存在需设置 overwrite；不能在工作区与技能目录之间移动，SKILL.md 本身不能移动。',
  parameters: movePathSchema,
  execute: executeMovePath,
  programmatic: true,
} satisfies ClientToolDefinition<typeof movePathSchema>;

const cursorError = '请使用上一次搜索返回的 next_cursor。';
const queryError = `必须是 1 到 ${FILE_SEARCH_LIMITS.maxQueryLength} 字符的单行文本。`;
const cursorIndex = z
  .int({error: cursorError})
  .nonnegative({error: cursorError});
const cursor = z
  .strictObject(
    {file: cursorIndex, line: cursorIndex, offset: cursorIndex},
    {error: cursorError},
  )
  .default({file: 0, line: 0, offset: 0})
  .describe('原样传入上一次同参数搜索的 next_cursor，首次省略');
const searchTextSchema = z.strictObject({
  path: directory,
  pattern,
  query: stringParam
    .min(1, queryError)
    .max(FILE_SEARCH_LIMITS.maxQueryLength, queryError)
    .regex(/^[^\r\n]*$/, queryError)
    .describe('要匹配的单行文本'),
  case_sensitive: z
    .boolean()
    .default(true)
    .describe('默认区分大小写；false 时忽略大小写'),
  cursor,
});

async function executeSearchText(
  args: z.output<typeof searchTextSchema>,
  {workspace, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await searchText(args, workspace, signal))};
}

const searchTextDefinition = {
  description:
    '递归搜索 UTF-8 文本文件中的字面量，默认区分大小写（case_sensitive: false 可忽略）。path 默认是应用内根目录（.）。返回 {matches: [{path, line, text}], next_cursor}。即使本页没有命中，只要 next_cursor 非 null 就可继续。',
  parameters: searchTextSchema,
  execute: executeSearchText,
  programmatic: true,
} satisfies ClientToolDefinition<typeof searchTextSchema>;

const readFileSchema = z.strictObject({
  path: skillPathParam,
  offset,
  tail_lines: z
    .int({error: '必须是正整数。'})
    .min(1, {error: '必须是正整数。'})
    .max(FILE_LIMITS.maxTailLines)
    .optional()
    .describe(
      `读取末尾 N 行（1 到 ${FILE_LIMITS.maxTailLines}），优先于 offset；返回 start_line/end_line`,
    ),
});

async function executeReadFile(
  args: z.output<typeof readFileSchema>,
  {workspace, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: JSON.stringify(await readTextFile(args, workspace, signal))};
}

const readFileDefinition = {
  description: `按 UTF-16 字符偏移分页读取 UTF-8 文本，每页最多 ${FILE_LIMITS.textPageChars} 字符；也可用 tail_lines 读取末尾 N 行。请使用 workspace/ 或 skills/<名称>/ 开头的完整路径。`,
  parameters: readFileSchema,
  execute: executeReadFile,
  programmatic: true,
} satisfies ClientToolDefinition<typeof readFileSchema>;

function writeMessage({path, changed}: {path: string; changed: boolean}) {
  return changed ? `已保存 ${path}` : `文件内容未发生变化：${path}`;
}

const writeFileSchema = z.strictObject({
  path: pathParam,
  content: stringParam,
  overwrite: z.boolean().default(false),
});

async function executeWriteFile(
  args: z.output<typeof writeFileSchema>,
  {workspace, signal, script}: ClientToolContext,
): Promise<ClientToolResult> {
  if (script && script.writeCount >= FILE_LIMITS.maxWritesPerScript) {
    throw new Error(
      `每次脚本执行最多保存 ${FILE_LIMITS.maxWritesPerScript} 个文件。`,
    );
  }
  const written = await writeTextFile(
    args,
    workspace,
    signal,
    script
      ? FILE_LIMITS.maxWriteBytesPerScript - script.writeBytes
      : Number.POSITIVE_INFINITY,
  );
  if (script) {
    script.writeCount += 1;
    if (written.changed) {
      script.savedPaths.push(written.path);
      script.writeBytes += written.bytes;
    }
    return {text: JSON.stringify({path: written.path})};
  }
  return {text: writeMessage(written)};
}

const writeFileDefinition = {
  description:
    '在 workspace/ 或 skills/<名称>/ 创建 UTF-8 文本文件，例如 workspace/notes.md、skills/notes/SKILL.md。写入 SKILL.md 时会校验 Skill 格式；覆盖已有文件需设置 overwrite。',
  parameters: writeFileSchema,
  execute: executeWriteFile,
  programmatic: true,
  inputLimit: WRITE_TOOL_INPUT_LIMIT,
} satisfies ClientToolDefinition<typeof writeFileSchema>;

const editFileSchema = z.strictObject({
  path: pathParam,
  old_text: stringParam.min(1, '不能为空。'),
  new_text: stringParam,
  all: z.boolean().default(false),
});

async function executeEditFile(
  args: z.output<typeof editFileSchema>,
  {workspace, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  return {
    text: JSON.stringify(await editTextFile(args, workspace, signal)),
  };
}

const editFileDefinition = {
  description:
    '在 workspace/ 或 skills/ 的 UTF-8 文本文件中替换 old_text，返回 {path, changed, replaced}。默认要求唯一匹配；all: true 替换全部；修改 SKILL.md 后会重新校验 Skill 格式。',
  parameters: editFileSchema,
  execute: executeEditFile,
} satisfies ClientToolDefinition<typeof editFileSchema>;

const readImageSchema = z.strictObject({path: skillPathParam});

async function executeReadImage(
  args: z.output<typeof readImageSchema>,
  {workspace, signal, imageBudget}: ClientToolContext,
): Promise<ClientToolResult> {
  const image = await readImageFile(args, workspace, signal, imageBudget);
  return {
    text: `已读取图片 ${image.path}`,
    imageUrl: `data:${image.mime};base64,${image.content}`,
  };
}

const readImageDefinition = {
  description:
    '读取 PNG、JPEG、GIF 或 WebP 图片并交给视觉模型。请使用 workspace/ 或 skills/<名称>/ 开头的完整路径。',
  parameters: readImageSchema,
  execute: executeReadImage,
  requiresImages: true,
} satisfies ClientToolDefinition<typeof readImageSchema>;

const webQuery = stringParam
  .refine(value => value.trim().length > 0, '不能全为空白。')
  .refine(
    value => [...value].length <= WEB_TOOL_LIMITS.maxQueryLength,
    `不能超过 ${WEB_TOOL_LIMITS.maxQueryLength} 个字符。`,
  )
  .describe(
    '搜索词，支持 site:、-site:、-"短语"、"精确短语"、lang:、after:、before: 等搜索语法',
  );

const webSearchSchema = z.strictObject({
  query: webQuery,
  count: z
    .int({error: '必须是整数。'})
    .min(1, {
      error: `必须在 1 到 ${WEB_TOOL_LIMITS.maxResults} 之间。`,
    })
    .max(WEB_TOOL_LIMITS.maxResults, {
      error: `必须在 1 到 ${WEB_TOOL_LIMITS.maxResults} 之间。`,
    })
    .default(WEB_TOOL_LIMITS.defaultResults)
    .describe(
      `返回条数，默认 ${WEB_TOOL_LIMITS.defaultResults}，最多 ${WEB_TOOL_LIMITS.maxResults}`,
    ),
});

async function executeWebSearch(
  args: z.output<typeof webSearchSchema>,
  {web, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  if (!web) {
    throw new Error('联网搜索当前不可用，请检查设置。');
  }
  const response = await web.search(args.query, {
    count: args.count,
    signal,
  });
  return {
    text: JSON.stringify({
      query: args.query,
      results: response.results.slice(0, args.count).map(item => {
        const result: {
          title: string;
          url: string;
          site_name?: string;
          date?: string;
          summary?: string;
        } = {
          title: item.title || item.url,
          url: item.url,
        };
        if (item.site_name) result.site_name = item.site_name;
        if (item.date) result.date = item.date;
        const summary = item.summary || item.snippet;
        if (summary) {
          result.summary = summary.slice(0, WEB_TOOL_LIMITS.maxSummaryChars);
        }
        return result;
      }),
    }),
  };
}

const webSearchDefinition = {
  description: `联网搜索网页，返回标题、链接、站点、日期与摘要。需要最新信息或外部资料时使用；需要网页正文时读取具体链接，不要编造未读取的网页内容。query 支持 site:、lang:、after: 等搜索语法，最多返回 ${WEB_TOOL_LIMITS.maxResults} 条。`,
  parameters: webSearchSchema,
  execute: executeWebSearch,
  feature: 'web_search',
} satisfies ClientToolDefinition<typeof webSearchSchema>;

const webFetchSchema = z.strictObject({
  url: stringParam
    .min(1, '不能为空。')
    .max(WEB_TOOL_LIMITS.maxUrlLength, '链接过长。')
    .describe('要读取的网页地址，必须是含 host 的 HTTP/HTTPS URL'),
});

/** 只接受 HTTP/HTTPS 且不带凭据的地址，避免把 API Key 或本机路径带进请求。 */
function normalizeWebUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('网页地址无效，需要是完整的 HTTP/HTTPS 链接。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('网页地址必须以 http:// 或 https:// 开头。');
  }
  if (!url.host || url.username || url.password) {
    throw new Error('网页地址需要包含有效域名，且不能携带用户名或密码。');
  }
  return url.toString();
}

async function executeWebFetch(
  args: z.output<typeof webFetchSchema>,
  {web, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  if (!web) {
    throw new Error('网页读取当前不可用，请检查设置。');
  }
  const url = normalizeWebUrl(args.url);
  const page = await web.fetch(url, {signal});
  const truncated = page.content.length > WEB_TOOL_LIMITS.maxContentChars;
  return {
    text: JSON.stringify({
      url,
      title: page.title || url,
      content: truncated
        ? page.content.slice(0, WEB_TOOL_LIMITS.maxContentChars)
        : page.content,
      ...(truncated ? {truncated: true} : {}),
    }),
  };
}

const webFetchDefinition = {
  description: `读取单个网页并返回 Markdown 正文，例如用户给出链接或搜索结果需要展开时。url 必须是 HTTP/HTTPS 地址；正文超过 ${WEB_TOOL_LIMITS.maxContentChars} 字符会被截断。`,
  parameters: webFetchSchema,
  execute: executeWebFetch,
  feature: 'web_fetch',
} satisfies ClientToolDefinition<typeof webFetchSchema>;

const codeExecSchema = z.strictObject({
  code: stringParam.min(1).max(JAVASCRIPT_LIMITS.maxCodeLength),
});

async function executeCode(
  {code}: z.output<typeof codeExecSchema>,
  {signal, runScript}: ClientToolContext,
): Promise<ClientToolResult> {
  return {text: await runScript(code, signal)};
}

const codeExecDefinition = {
  description:
    '在独立 JavaScript 环境中编排本地文件工具并处理数据。使用 await tools.call(name, args) 调用工具，用 return 返回最终结果。脚本无网络、定时器和 Intl，可用 TextEncoder/TextDecoder/atob/btoa；异常会附带最近工具调用。',
  parameters: codeExecSchema,
  execute: executeCode,
} satisfies ClientToolDefinition<typeof codeExecSchema>;

async function executeAskUser(
  args: z.output<typeof askUserSchema>,
  {callId, signal}: ClientToolContext,
): Promise<ClientToolResult> {
  const answer = await requestUserAnswer(callId, toAskUserPrompt(args), signal);
  return {
    text: JSON.stringify({
      question: args.question,
      selected: answer.selected,
      custom: answer.custom ?? null,
      ...(answer.timedOut
        ? {
            timed_out: true,
            message: `用户未在 ${ASK_USER_LIMITS.timeoutMs / 1000} 秒内选择，请自行判断后续行动。`,
          }
        : {}),
    }),
  };
}

const askUserDefinition = {
  description: `当关键选择会实质改变结果、需要用户拍板时，向用户提问并提供 2–4 个选项。应用会暂停本轮，直到用户选择、输入自定义回答或停止生成；结果以 JSON 返回。若用户在 ${ASK_USER_LIMITS.timeoutMs / 1000} 秒内没有确认（聚焦自定义输入框期间暂停计时），应用会自动继续并返回 {timed_out: true, selected: []}，此时请自行判断后续行动。不要为可以合理推断的小事提问，也不要用它征求确认已明确的要求。`,
  parameters: askUserSchema,
  execute: executeAskUser,
} satisfies ClientToolDefinition<typeof askUserSchema>;

export const clientToolDefinitions = {
  list_dir: listDirectoryDefinition,
  find_files: findFilesDefinition,
  search_text: searchTextDefinition,
  read_file: readFileDefinition,
  write_file: writeFileDefinition,
  edit_file: editFileDefinition,
  read_image: readImageDefinition,
  web_search: webSearchDefinition,
  web_fetch: webFetchDefinition,
  delete_path: deletePathDefinition,
  move_path: movePathDefinition,
  code_exec: codeExecDefinition,
  ask_user: askUserDefinition,
} satisfies Record<string, ClientToolDefinition>;
