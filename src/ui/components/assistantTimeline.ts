import type {
  AssistantMessage,
  AssistantSegment,
  ClientToolCall,
} from '../../domain/chat/types';
import {isWebTool} from './webToolPresentation';

export type ThinkingBlock = {
  kind: 'thinking';
  text: string;
  streaming: boolean;
  startedAt: number;
  endedAt?: number;
};

export type AssistantBlock =
  | ThinkingBlock
  | {kind: 'web_tool'; call: ClientToolCall}
  | {kind: 'client_tool'; call: ClientToolCall; segmentIndex: number}
  | {kind: 'text'; text: string; segmentIndex: number};

export type ProcessStep = Extract<
  AssistantBlock,
  {kind: 'thinking' | 'web_tool'}
>;

export type DisplayBlock =
  | AssistantBlock
  | {kind: 'process'; steps: ProcessStep[]};

type ThinkingSegment = Extract<AssistantSegment, {kind: 'thinking'}>;

/**
 * 把正文前的思考与网页工具步骤折叠成一组。
 *
 * 只有出现网页工具时才生成 `process` 分组；纯思考仍按普通块渲染，避免把
 * “思考”误包装成“联网过程”。文件工具等客户端工具不进入过程组，保持可见。
 */
export function groupToolProcess(blocks: AssistantBlock[]): DisplayBlock[] {
  const grouped: DisplayBlock[] = [];
  let steps: ProcessStep[] = [];

  const flush = () => {
    if (steps.some(step => step.kind === 'web_tool')) {
      grouped.push({kind: 'process', steps});
    } else {
      grouped.push(...steps);
    }
    steps = [];
  };

  for (const block of blocks) {
    if (block.kind === 'thinking' || block.kind === 'web_tool') {
      steps.push(block);
    } else {
      flush();
      grouped.push(block);
    }
  }
  flush();
  return grouped;
}

/** 合并相邻 thinking 片段，并保留网页工具、客户端工具与正文的时间线顺序。 */
export function toBlocks(message: AssistantMessage): AssistantBlock[] {
  const blocks: AssistantBlock[] = [];
  let thinking: ThinkingSegment[] = [];

  const flushThinking = () => {
    if (thinking.length === 0) {
      return;
    }
    const last = thinking[thinking.length - 1];
    const startedAt = thinking[0].startedAt;
    let endedAt: number | undefined;
    for (const segment of thinking) {
      if (segment.endedAt !== undefined) {
        endedAt = segment.endedAt;
      }
    }
    blocks.push({
      kind: 'thinking',
      text: thinking.map(segment => segment.text).join('\n\n'),
      streaming: last.done !== true,
      startedAt,
      endedAt,
    });
    thinking = [];
  };

  for (const [segmentIndex, segment] of message.segments.entries()) {
    if (segment.kind === 'thinking') {
      thinking.push(segment);
      continue;
    }
    flushThinking();
    if (segment.kind === 'client_tool') {
      blocks.push(
        isWebTool(segment.call.name)
          ? {kind: 'web_tool', call: segment.call}
          : {kind: 'client_tool', call: segment.call, segmentIndex},
      );
    } else if (segment.kind === 'text') {
      blocks.push({kind: 'text', text: segment.text, segmentIndex});
    }
  }
  flushThinking();
  return blocks;
}
