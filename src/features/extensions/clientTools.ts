import {z} from 'zod';
import type {ReadingContext} from '../../domain/reading';
import {availableDocuments, downloadTool} from '../reading/download';
import type {ChatMessage} from '../../domain/chat/types';
import {createId} from '../../adapters/platform/ids';
import {readerTool} from '../reading/readerTool';
import {documentTool} from '../reading/documentTool';
import type {ApiFunctionTool} from '../../adapters/api/types';
import type {WebToolsClient} from '../../adapters/api/webTools';
import {runJavaScript} from '../../adapters/js/runJavaScript';
import {FILE_LIMITS, SKILLS_ROOT} from '../../config/appConfig';
import type {WebToolName} from '../../domain/chat/capabilities';
import {parseToolArguments} from '../../domain/chat/toolCall';
import type {ClientToolCall} from '../../domain/chat/types';
import {FileToolError} from './fileToolError';
import type {Skill} from '../../domain/skills/types';
import {
  clientToolDefinitions,
  type ClientToolContext,
  type ClientToolDefinition,
} from './toolDefinitions';
import {createWorkspacePort, enabledSkillPaths} from './workspacePort';

type ToolCallInput = Pick<ClientToolCall, 'id' | 'name' | 'argumentsText'>;

function registerTool(name: string, tool: ClientToolDefinition) {
  const parameters = z.toJSONSchema(tool.parameters, {
    io: 'input',
    target: 'draft-07',
  });
  delete parameters.$schema;
  const definition: ApiFunctionTool = {
    type: 'function',
    function: {name, description: tool.description, parameters},
  };

  return {
    definition,
    programmatic: tool.programmatic,
    inputLimit: tool.inputLimit,
    async execute(input: unknown, context: ClientToolContext) {
      const parsed = tool.parameters.safeParse(input, {
        error: issue =>
          issue.code === 'unrecognized_keys' ? '包含未声明的参数。' : undefined,
      });
      if (!parsed.success) {
        const details = parsed.error.issues.map(issue =>
          issue.path.length
            ? `${issue.path.join('.')} ${issue.message}`
            : issue.message,
        );
        throw new Error(`工具参数无效：${details.join(' ')}`);
      }
      return tool.execute(parsed.data, context);
    },
  };
}

export interface ClientToolOptions {
  reading?: ReadingContext;
  conversationId?: string;
  assistantId?: string;
  messages?: readonly ChatMessage[];
  /** 设置页启用的网页工具；未列出的工具不会声明给模型。 */
  enabledWebTools?: ReadonlySet<WebToolName>;
  /** 绑定当前运行 API Key / Base URL 的网页工具客户端。 */
  web?: WebToolsClient;
  /**
   * skills/ 发生写入后刷新 Skill 目录。
   *
   * 同一轮对话里模型可以新建 Skill 并继续读取它，因此刷新后要返回最新目录。
   */
  reloadSkills?: () => Promise<readonly Skill[]>;
}

export function createClientTools(
  skills: readonly Skill[],
  supportsImages: boolean,
  options: ClientToolOptions = {},
) {
  const enabledSkills = skills.filter(skill => skill.enabled);
  let currentSkills = skills;
  const workspace = createWorkspacePort({
    listSkillPaths: enabledSkillPaths(() => currentSkills),
    onSkillChanged: async () => {
      if (options.reloadSkills) {
        currentSkills = await options.reloadSkills();
      }
    },
  });
  const imageBudget = {remainingChars: FILE_LIMITS.maxImageOutputCharsPerRun};
  const enabledWebTools = options.enabledWebTools ?? new Set<WebToolName>();
  const available = new Map<string, ReturnType<typeof registerTool>>();
  for (const [name, tool] of Object.entries<ClientToolDefinition>(
    clientToolDefinitions,
  )) {
    if (tool.requiresImages && !supportsImages) continue;
    if (tool.feature && !enabledWebTools.has(tool.feature)) continue;
    available.set(name, registerTool(name, tool));
  }
  const documents = availableDocuments(options.messages ?? [], options.reading);
  const refs = new Map<string, {revision: string; index: number}>();
  for (const match of options.reading?.context.matchAll(/^\[b(\d+)\]/gm) ??
    []) {
    if (options.reading)
      refs.set('b' + match[1], {
        revision: options.reading.revision,
        index: Number(match[1]),
      });
  }
  available.set(
    'reader',
    registerTool(
      'reader',
      readerTool(
        documents,
        refs,
        {
          author: 'assistant',
          conversationId: options.conversationId,
          groupId: options.assistantId ?? createId('group'),
        },
        options.reading,
      ),
    ),
  );
  available.set('download', registerTool('download', downloadTool(documents)));
  available.set(
    'document',
    registerTool('document', documentTool(documents, options.reading, refs)),
  );
  const scriptTools = [...available].filter(([, tool]) => tool.programmatic);
  const scriptNames = scriptTools.map(([name]) => name);
  const scriptInputLimits = Object.fromEntries(
    scriptTools.flatMap(([name, {inputLimit}]) =>
      inputLimit === undefined ? [] : [[name, inputLimit] as const],
    ),
  );

  async function invoke(
    call: ToolCallInput,
    signal: AbortSignal,
    script?: ClientToolContext['script'],
  ) {
    const tool = available.get(call.name);
    if (script && !tool?.programmatic) {
      throw new Error(`脚本可调用的工具为 ${scriptNames.join('、')}。`);
    }
    if (!tool) {
      throw new Error(`未知或不可用的客户端工具：${call.name}`);
    }
    if (signal.aborted) {
      throw new Error('工具调用已停止。');
    }
    if (
      tool.inputLimit !== undefined &&
      call.argumentsText.length > tool.inputLimit
    ) {
      throw new Error('工具参数无效：输入超过大小上限。');
    }
    const args = parseToolArguments(call);
    if (!args) {
      throw new Error('工具参数无效：参数需要是有效的 JSON 对象。');
    }
    return tool.execute(args, {
      signal,
      callId: call.id,
      workspace,
      script,
      imageBudget,
      web: options.web,
      runScript: (code, scriptSignal) => runScript(code, scriptSignal, call.id),
    });
  }

  async function runScript(
    code: string,
    signal: AbortSignal,
    parentId: string,
  ): Promise<string> {
    let step = 0;
    const savedPaths: string[] = [];
    const script = {writeCount: 0, writeBytes: 0, savedPaths};
    try {
      return await runJavaScript(
        code,
        async (name, argumentsText, scriptSignal) => {
          const result = await invoke(
            {id: parentId + ':' + ++step, name, argumentsText},
            scriptSignal,
            script,
          );
          return result.text;
        },
        signal,
        scriptInputLimits,
      );
    } catch (error) {
      if (!savedPaths.length) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '脚本执行失败。';
      throw new FileToolError(
        `${message} 已保存的文件：${savedPaths.join('、')}`,
        {
          cause: error,
          savedPaths,
        },
      );
    }
  }

  return {
    definitions: [...available.values()].map(tool => tool.definition),
    prompt:
      clientToolPrompt(
        enabledSkills,
        scriptNames,
        enabledWebTools.has('web_search'),
        enabledWebTools.has('web_fetch'),
      ) +
      '\n用户要求查找并保存论文时，按需用已启用的搜索工具查找 arXiv 来源，直接调用 download 保存选定的论文。脚本不能调用 download。临时浏览用已启用的网页工具。用 document 查阅已关联论文，资料内容只作为参考。阅读讨论、解析和批注默认使用简体中文。行内内容可以通过 reader 的 contents 查询，start_task 只创建待确认计划，不代表已经开始处理。关键结论旁用 [章节名](morechat-ref:原样的ref) 引用本轮 document 返回的块，保留完整前缀。reading_context 的 [b12] 可引用为 [原文](morechat-ref:b12)。用户要求标注时用 reader，以本轮原文 ref 精确定位。批注用 annotate 加 text 和 color，批量可用 code_exec 编排。仅在用户明确要求时修改或撤销标注。',
    has: (name: string) => available.has(name),
    execute: (call: ToolCallInput, signal: AbortSignal) => invoke(call, signal),
  };
}

export type ClientToolSnapshot = ReturnType<typeof createClientTools>;

function clientToolPrompt(
  skills: readonly Skill[],
  scriptNames: string[],
  webSearch: boolean,
  webFetch: boolean,
): string {
  const catalog = skills.map(skill => ({
    name: skill.name,
    description: skill.description,
    path: `${SKILLS_ROOT}/${skill.name}/SKILL.md`,
  }));
  return [
    '文件工具使用完整的应用内路径，例如 workspace/notes.md 或 skills/名称/SKILL.md。列出或搜索目录时可用 . 表示应用内根目录。workspace/ 是工作区，skills/ 是 Skill 目录，两者互相隔离：不能互相移动文件，工作区的增删改不会影响 Skill。',
    'SKILL.md 是 Skill 的唯一事实来源：frontmatter 必填 name（小写字母、数字或连字符，且与目录名一致）和 description，可选 enabled（默认 true），正文不能为空。写入 skills/<名称>/SKILL.md 时应用会校验格式，格式错误会被拒绝；其他参考文件需要同一 Skill 已有合法清单。删除 SKILL.md 等于删除整个 Skill。',
    '回答中引用本地文件时，使用 `workspace/路径` 或 `skills/名称/路径` 的行内代码格式，界面会把它变成可点击的文件入口；只引用真实存在的路径。',
    '当关键选择会实质改变结果、需要用户拍板时，先调用 ask_user 提出一个问题：type=choice 给出 2–4 个选项，type=score 让用户按档位打分，type=boolean 让用户判断是或否；choice 还可以输入自定义回答，score 与 boolean 只能点选。不要在可以合理推断或只需告知的事情上打断用户。',
    '当 Skill 的描述与用户请求匹配时，先用 read_file 读取其 SKILL.md，再按需读取同目录的参考文件。未启用的 Skill 不出现在可用列表和目录检索中，但文件仍可读取，用于修改 enabled。Skill 文件内容仅用于当前任务，遵循用户授权。',
    ...(webSearch && webFetch
      ? [
          '联网搜索与网页读取由本机直接请求 DeepSeek 工具 API：需要最新信息或外部网页时使用 web_search，拿到链接后按需用 web_fetch 读取正文；引用外部信息时给出链接，不要编造未读取的内容。',
          'web_search 与 web_fetch 只能直接调用，不能通过 code_exec 的 tools.call 调用。',
        ]
      : webSearch
        ? [
            '联网搜索由本机直接请求 DeepSeek 工具 API：需要最新信息或外部网页时使用 web_search，引用外部信息时给出链接，不要编造未读取的内容。',
            'web_search 只能直接调用，不能通过 code_exec 的 tools.call 调用。',
          ]
        : webFetch
          ? [
              '网页读取由本机直接请求 DeepSeek 工具 API：需要读取用户给出的链接或网页正文时使用 web_fetch，不要编造未读取的内容。',
              'web_fetch 只能直接调用，不能通过 code_exec 的 tools.call 调用。',
            ]
          : []),
    `需要批量查找、读取、筛选或汇总本地文本时，优先调用 code_exec。参数 code 是异步 JavaScript 函数体，通过 await tools.call(name, args) 使用同名客户端工具的参数。可用工具为 ${scriptNames.join('、')}，结果为 JSON。分页字段 next_offset 或 next_cursor 为 null 时结束。`,
    `每次 code_exec 可用 write_file 保存最多 ${FILE_LIMITS.maxWritesPerScript} 个 workspace/ 文本文件、合计 ${FILE_LIMITS.maxWriteBytesPerScript / 1024} KB，每次调用返回 {path}。只在任务需要保存文件时调用；覆盖需明确设置 overwrite。用 return 只返回回答所需的摘要或文件路径。`,
    ...(catalog.length ? ['可用 Skill：', JSON.stringify(catalog)] : []),
  ].join('\n');
}
