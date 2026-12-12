import {create} from 'zustand';
import {z} from 'zod';
import {ASK_USER_LIMITS} from '../../config/appConfig';
import {parseToolArguments} from '../../domain/chat/toolCall';
import type {ClientToolCall} from '../../domain/chat/types';

export type AskUserKind = 'choice' | 'score' | 'boolean';

export interface AskUserOption {
  label: string;
  description?: string;
}

interface AskUserPromptBase {
  question: string;
  header?: string;
}

/** 从给定选项里选一个或多个。 */
export interface AskUserChoicePrompt extends AskUserPromptBase {
  type: 'choice';
  options: AskUserOption[];
  multiSelect: boolean;
}

/** 按档位打分，用于程度类判断。 */
export interface AskUserScorePrompt extends AskUserPromptBase {
  type: 'score';
  min: number;
  max: number;
  lowLabel?: string;
  highLabel?: string;
}

/** 是或否的判定，用于门控类决策。 */
export interface AskUserBooleanPrompt extends AskUserPromptBase {
  type: 'boolean';
  yesLabel: string;
  noLabel: string;
}

export type AskUserPrompt =
  | AskUserChoicePrompt
  | AskUserScorePrompt
  | AskUserBooleanPrompt;

export interface AskUserAnswer {
  /** choice 的选中标签；score 与 boolean 为空数组。 */
  selected: string[];
  /** score 的档位或 boolean 的真假；choice 不使用。 */
  value?: number | boolean;
  custom?: string;
  /** 用户未在时限内确认，工具按“未选择”继续。 */
  timedOut?: boolean;
}

export interface AskUserResult {
  type: AskUserKind;
  question: string;
  selected: string[];
  value?: number | boolean;
  custom: string | null;
  timedOut?: boolean;
}

export type AskUserPending = AskUserPrompt & {
  callId: string;
  /** 绝对截止时间，界面用它与当前时间计算剩余秒数。 */
  expiresAt: number;
  timeoutMs: number;
  /** 用户正在输入自定义回答时暂停计时。 */
  paused: boolean;
  /** 暂停时冻结的剩余毫秒数。 */
  remainingMs: number;
};

type PendingAskUser = AskUserPending & {
  resolve: (answer: AskUserAnswer) => void;
  reject: (error: Error) => void;
  pause: () => void;
  resume: () => void;
};

interface AskUserState {
  pending: Record<string, PendingAskUser>;
  submit: (callId: string, answer: AskUserAnswer) => void;
  cancel: (callId: string) => void;
  /** 超时后按“未选择”结束，让对话继续。 */
  expire: (callId: string) => void;
  /** 用户聚焦自定义输入框时暂停计时。 */
  pause: (callId: string) => void;
  /** 用户离开输入框时恢复计时。 */
  resume: (callId: string) => void;
}

const removed = <T extends Record<string, PendingAskUser>>(
  pending: T,
  callId: string,
): T => {
  const next = {...pending};
  delete next[callId];
  return next;
};

/**
 * 提问队列。
 *
 * `ask_user` 工具执行时在这里登记一个 Promise，界面提交答案或本轮取消后
 * 才继续；未回答的提问只存在于内存中，冷启动后会由持久化层统一收尾。
 */
export const useAskUserStore = create<AskUserState>()((set, get) => ({
  pending: {},

  submit: (callId, answer) => {
    const pending = get().pending[callId];
    if (!pending) {
      return;
    }
    set(state => ({pending: removed(state.pending, callId)}));
    pending.resolve(answer);
  },

  cancel: callId => {
    const pending = get().pending[callId];
    if (!pending) {
      return;
    }
    set(state => ({pending: removed(state.pending, callId)}));
    pending.reject(new Error('提问已取消。'));
  },

  expire: callId => {
    const pending = get().pending[callId];
    if (!pending) {
      return;
    }
    set(state => ({pending: removed(state.pending, callId)}));
    pending.resolve({selected: [], timedOut: true});
  },

  pause: callId => {
    get().pending[callId]?.pause();
  },

  resume: callId => {
    get().pending[callId]?.resume();
  },
}));

/**
 * 向用户提问并等待作答。
 *
 * 工具层只拿到 `callId` 与取消信号：取消时从队列移除并 reject，避免界面
 * 留下无法回答的卡片；超时则按“未选择”resolve，让模型继续推进；迟到提交
 * 由 `submit` 的队列检查丢弃。
 */
export function requestUserAnswer(
  callId: string,
  prompt: AskUserPrompt,
  signal: AbortSignal,
  timeoutMs: number = ASK_USER_LIMITS.timeoutMs,
): Promise<AskUserAnswer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expiresAt = Date.now() + timeoutMs;
    let remainingMs = timeoutMs;
    let paused = false;

    const onAbort = () => useAskUserStore.getState().cancel(callId);
    const clear = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };
    const settle = (work: () => void) => {
      if (settled) return;
      settled = true;
      clear();
      signal.removeEventListener('abort', onAbort);
      work();
    };
    const finish = (answer: AskUserAnswer) => settle(() => resolve(answer));
    const fail = (error: Error) => settle(() => reject(error));
    const schedule = (ms: number) => {
      clear();
      timer = setTimeout(() => useAskUserStore.getState().expire(callId), ms);
    };
    const update = (
      patch: Partial<
        Pick<AskUserPending, 'expiresAt' | 'paused' | 'remainingMs'>
      >,
    ) =>
      useAskUserStore.setState(state => {
        const current = state.pending[callId];
        return current
          ? {pending: {...state.pending, [callId]: {...current, ...patch}}}
          : state;
      });

    const pause = () => {
      if (settled || paused) return;
      paused = true;
      remainingMs = Math.max(0, expiresAt - Date.now());
      clear();
      update({paused: true, remainingMs});
    };
    const resume = () => {
      if (settled || !paused) return;
      paused = false;
      if (remainingMs <= 0) {
        useAskUserStore.getState().expire(callId);
        return;
      }
      expiresAt = Date.now() + remainingMs;
      update({paused: false, expiresAt, remainingMs});
      schedule(remainingMs);
    };

    if (signal.aborted) {
      fail(new Error('提问已取消。'));
      return;
    }

    useAskUserStore.setState(state => ({
      pending: {
        ...state.pending,
        [callId]: {
          ...prompt,
          callId,
          expiresAt,
          timeoutMs,
          paused: false,
          remainingMs,
          resolve: finish,
          reject: fail,
          pause,
          resume,
        },
      },
    }));
    signal.addEventListener('abort', onAbort, {once: true});
    schedule(timeoutMs);
  });
}

const promptText = z.string({error: '必须是字符串。'}).trim();

/** score 未指定区间时的默认档位；答案由人填写，1–5 比 0–5 更自然。 */
const DEFAULT_SCORE_MIN = 1;
const DEFAULT_SCORE_MAX = 5;

const scoreBound = z.number({error: '必须是数字。'}).int('必须是整数。');

export const askUserSchema = z
  .strictObject({
    type: z
      .enum(['choice', 'score', 'boolean'])
      .default('choice')
      .describe(
        '回答形式：choice 从选项里选一个，score 按档位打分，boolean 判断是或否',
      ),
    question: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxQuestionLength)
      .describe('向用户提出的问题：说明需要决定什么，以及不同选择的后果'),
    header: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxHeaderLength)
      .optional()
      .describe('可选短标题，例如“保存位置”或“发布方式”'),
    options: z
      .array(
        z.strictObject({
          label: promptText
            .min(1, '不能为空。')
            .max(ASK_USER_LIMITS.maxOptionLabelLength)
            .describe('选项名称，尽量简短'),
          description: promptText
            .max(ASK_USER_LIMITS.maxOptionDescriptionLength)
            .optional()
            .describe('该选项影响的简短说明'),
        }),
        {error: '需要提供选项。'},
      )
      .min(2, '至少提供两个选项。')
      .max(ASK_USER_LIMITS.maxOptions)
      .refine(
        items => new Set(items.map(item => item.label)).size === items.length,
        '选项不能重复。',
      )
      .optional()
      .describe('choice 专用：2–4 个互不相同的决策选项'),
    multi_select: z
      .boolean()
      .default(false)
      .describe('choice 专用：允许一次选择多个选项时设为 true'),
    min: scoreBound
      .min(0)
      .max(9)
      .optional()
      .describe('score 专用：最低档位，默认 1'),
    max: scoreBound
      .min(0)
      .max(9)
      .optional()
      .describe(
        `score 专用：最高档位，默认 5；档位数量（max - min + 1）不超过 ${ASK_USER_LIMITS.maxScoreLevels}`,
      ),
    low_label: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxOptionDescriptionLength)
      .optional()
      .describe('score 专用：最低档的含义，例如“很不满意”'),
    high_label: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxOptionDescriptionLength)
      .optional()
      .describe('score 专用：最高档的含义，例如“很满意”'),
    yes_label: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxOptionLabelLength)
      .optional()
      .describe('boolean 专用：肯定选项的文案，默认“是”'),
    no_label: promptText
      .min(1, '不能为空。')
      .max(ASK_USER_LIMITS.maxOptionLabelLength)
      .optional()
      .describe('boolean 专用：否定选项的文案，默认“否”'),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({code: 'custom', path: [path], message});

    if (value.type === 'choice') {
      if (!value.options) {
        issue('options', 'choice 需要提供 2–4 个选项。');
      }
    } else {
      if (value.options) {
        issue('options', 'options 只用于 choice。');
      }
      if (value.multi_select) {
        issue('multi_select', 'multi_select 只用于 choice。');
      }
    }

    if (value.type === 'score') {
      const min = value.min ?? DEFAULT_SCORE_MIN;
      const max = value.max ?? DEFAULT_SCORE_MAX;
      if (max <= min) {
        issue('max', 'max 必须大于 min。');
      } else if (max - min + 1 > ASK_USER_LIMITS.maxScoreLevels) {
        issue('max', `档位不能超过 ${ASK_USER_LIMITS.maxScoreLevels} 个。`);
      }
    } else if (value.min !== undefined || value.max !== undefined) {
      issue('min', 'min 与 max 只用于 score。');
    }

    if (value.type !== 'score' && value.low_label !== undefined) {
      issue('low_label', 'low_label 与 high_label 只用于 score。');
    }
    if (value.type !== 'score' && value.high_label !== undefined) {
      issue('high_label', 'low_label 与 high_label 只用于 score。');
    }
    if (
      value.type !== 'boolean' &&
      (value.yes_label !== undefined || value.no_label !== undefined)
    ) {
      issue('yes_label', 'yes_label 与 no_label 只用于 boolean。');
    }
  });

export function toAskUserPrompt(
  input: z.output<typeof askUserSchema>,
): AskUserPrompt {
  const {question, header, type} = input;
  if (type === 'score') {
    return {
      type,
      question,
      ...(header ? {header} : {}),
      min: input.min ?? DEFAULT_SCORE_MIN,
      max: input.max ?? DEFAULT_SCORE_MAX,
      ...(input.low_label ? {lowLabel: input.low_label} : {}),
      ...(input.high_label ? {highLabel: input.high_label} : {}),
    };
  }
  if (type === 'boolean') {
    return {
      type,
      question,
      ...(header ? {header} : {}),
      yesLabel: input.yes_label ?? '是',
      noLabel: input.no_label ?? '否',
    };
  }
  return {
    type: 'choice',
    question,
    ...(header ? {header} : {}),
    options: input.options ?? [],
    multiSelect: input.multi_select,
  };
}

export function parseAskUserPrompt(
  call: Pick<ClientToolCall, 'argumentsText'>,
): AskUserPrompt | null {
  const parsed = askUserSchema.safeParse(parseToolArguments(call));
  return parsed.success ? toAskUserPrompt(parsed.data) : null;
}

/** 解析工具结果，用于回答后的静态展示；旧结果没有 type，按 choice 处理。 */
export function parseAskUserResult(
  result: string | undefined,
): AskUserResult | null {
  if (!result) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(result);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const selected = Array.isArray(record.selected)
      ? record.selected.filter(
          (item): item is string => typeof item === 'string' && !!item,
        )
      : [];
    const custom =
      typeof record.custom === 'string' && record.custom.trim()
        ? record.custom
        : null;
    const timedOut = record.timed_out === true;
    const value =
      typeof record.value === 'boolean'
        ? record.value
        : typeof record.value === 'number' && Number.isFinite(record.value)
          ? record.value
          : undefined;
    if (!selected.length && !custom && !timedOut && value === undefined) {
      return null;
    }
    const type: AskUserKind =
      record.type === 'score' || record.type === 'boolean'
        ? record.type
        : 'choice';
    return {
      type,
      question: typeof record.question === 'string' ? record.question : '',
      selected,
      custom,
      ...(value === undefined ? {} : {value}),
      ...(timedOut ? {timedOut: true} : {}),
    };
  } catch {
    return null;
  }
}
