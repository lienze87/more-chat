import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import Animated, {FadeIn, useReducedMotion} from 'react-native-reanimated';
import {motion} from '../theme/tokens';
import type {AssistantMessage} from '../../domain/chat/types';
import {DEFAULT_REFUSAL_MESSAGE} from '../../config/appConfig';
import {downloadReceipt} from '../../features/reading/download';
import {copyText} from '../../adapters/platform/clipboard';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Button} from '../primitives/Button';
import {Card} from '../primitives/Card';
import {Divider} from '../primitives/Divider';
import {showAlert} from '../primitives/dialogStore';
import {IconButton} from '../primitives/IconButton';
import {AskUserCard} from './AskUserCard';
import {CitationSources} from './CitationSources';
import {MarkdownText} from './MarkdownText';
import {StreamWait} from './StreamWait';
import {ThinkingBlock} from './ThinkingBlock';
import {ToolCard} from './ToolCard';
import {ToolProcessDisclosure} from './ToolProcessDisclosure';
import {
  groupToolProcess,
  toBlocks,
  type AssistantBlock,
  type ProcessStep,
} from './assistantTimeline';

interface AssistantMessageViewProps {
  message: AssistantMessage;
  references?: Map<string, {label: string; jump: () => void}>;
  onOpenRevision?: (revision: string) => void;
  onOpenLibrary?: () => void;
  isStreaming: boolean;
  onRegenerate: () => void;
  /** 点击回复里的本地路径时打开文件预览。 */
  onOpenFile?: (path: string) => void;
}

function renderProcessStep(
  step: ProcessStep,
  index: number,
  isStreaming: boolean,
  flush = false,
) {
  return step.kind !== 'thinking' ? (
    <ToolCard
      key={`web-tool-${step.call.id}-${index}`}
      call={step.call}
      flush={flush}
    />
  ) : (
    <ThinkingBlock
      key={`thinking-${index}`}
      text={step.text}
      streaming={step.streaming && isStreaming}
      startedAt={step.startedAt}
      endedAt={step.endedAt}
      flush={flush}
    />
  );
}

/** 助手消息：按时间线渲染思考块、工具卡片与 Markdown 正文。 */
export function AssistantMessageView({
  message,
  references,
  onOpenRevision,
  onOpenLibrary,
  isStreaming,
  onRegenerate,
  onOpenFile,
}: AssistantMessageViewProps) {
  const theme = useTheme();
  const {spacing} = theme;
  const blocks = useMemo(() => {
    const downloads = new Set<string>();
    return toBlocks(message).filter(block => {
      if (block.kind !== 'client_tool' || block.call.name !== 'download')
        return true;
      const receipt = downloadReceipt(block.call);
      if (!receipt) return true;
      if (downloads.has(receipt.revision_id)) return false;
      downloads.add(receipt.revision_id);
      return true;
    });
  }, [message]);
  const textBlocks = blocks.filter(
    (block): block is Extract<AssistantBlock, {kind: 'text'}> =>
      block.kind === 'text',
  );
  const annotations = textBlocks.length === 1 ? message.annotations : undefined;
  const displayBlocks =
    !isStreaming && message.status === 'complete' && textBlocks.length > 0
      ? groupToolProcess(blocks)
      : blocks;

  const [startedLive] = useState(isStreaming);
  const reduced = useReducedMotion();
  const canCopy = message.content.trim().length > 0 && !isStreaming;

  // 复制成功的短暂反馈：图标换成对勾，1.6s 后恢复。
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) {
        clearTimeout(copyTimer.current);
      }
    },
    [],
  );

  const handleCopy = useCallback(async () => {
    try {
      await copyText(message.content);
    } catch {
      showAlert('复制失败', '请检查应用或浏览器的剪贴板权限后重试。');
      return;
    }
    setCopied(true);
    if (copyTimer.current) {
      clearTimeout(copyTimer.current);
    }
    copyTimer.current = setTimeout(() => setCopied(false), 1600);
  }, [message.content]);
  const isEmpty =
    blocks.length === 0 && message.status === 'streaming' && isStreaming;

  return (
    <View aria-busy={isStreaming} style={{gap: spacing.xs}}>
      {displayBlocks.map((block, index) => {
        if (block.kind === 'process') {
          return (
            <ToolProcessDisclosure
              key={`process-${index}`}
              calls={block.steps.flatMap(step =>
                step.kind !== 'thinking' ? [step.call] : [],
              )}
            >
              {block.steps.map((step, stepIndex) => (
                <View key={`process-step-${stepIndex}`}>
                  {/* 步骤与折叠标题、步骤之间用分割线分层，不叠卡片。 */}
                  <Divider inset={spacing.md} />
                  {renderProcessStep(step, stepIndex, false, true)}
                </View>
              ))}
            </ToolProcessDisclosure>
          );
        }
        if (
          block.kind === 'thinking' ||
          block.kind === 'web_tool' ||
          block.kind === 'document_tool'
        ) {
          return renderProcessStep(block, index, isStreaming);
        }
        if (block.kind === 'client_tool') {
          if (
            block.call.name === 'reader' &&
            block.call.status === 'completed' &&
            block.call.result
          ) {
            try {
              if (JSON.parse(block.call.result).op === 'create') return null;
            } catch {
              /* 旧回执使用通用工具卡片 */
            }
          }
          return block.call.name === 'ask_user' ? (
            <AskUserCard
              key={`client-tool-${block.call.id}-${index}`}
              call={block.call}
            />
          ) : (
            <ToolCard
              key={`client-tool-${block.call.id}-${index}`}
              call={block.call}
              onOpenFile={onOpenFile}
              onOpenRevision={onOpenRevision}
              onOpenLibrary={onOpenLibrary}
            />
          );
        }
        return (
          <MarkdownText
            key={`text-${block.segmentIndex}`}
            content={block.text}
            streaming={
              isStreaming &&
              message.status === 'streaming' &&
              block === blocks.at(-1)
            }
            finish={
              startedLive &&
              message.status === 'complete' &&
              block === blocks.at(-1)
            }
            references={references}
            annotations={annotations}
            onOpenPath={onOpenFile}
          />
        );
      })}

      {isEmpty ? <StreamWait /> : null}
      {startedLive ? (
        <AppText aria-live="polite" style={styles.announcement}>
          {!isStreaming && message.status === 'complete' ? '回答已生成' : ''}
        </AppText>
      ) : null}

      {message.status === 'refused' ? (
        <Card
          variant="danger"
          padding="md"
          style={{marginTop: spacing.sm, gap: 4}}
        >
          <AppText variant="label" tone="danger">
            内容已拦截
          </AppText>
          <AppText variant="footnote" tone="secondary">
            {message.refusal || DEFAULT_REFUSAL_MESSAGE}
          </AppText>
        </Card>
      ) : null}

      {message.status === 'error' ? (
        <Card
          variant="danger"
          padding="md"
          style={{marginTop: spacing.sm, gap: 4}}
        >
          <AppText variant="label" tone="danger">
            生成失败
          </AppText>
          <AppText variant="footnote" tone="secondary">
            {message.error || '网络异常，请重试。'}
          </AppText>
          <View style={styles.retryRow}>
            <Button
              label="重试"
              icon="refresh"
              size="sm"
              variant="dangerSoft"
              onPress={onRegenerate}
            />
          </View>
        </Card>
      ) : null}

      {message.status === 'aborted' ? (
        <AppText
          variant="footnote"
          tone="tertiary"
          style={{marginTop: spacing.xs}}
        >
          已停止生成
        </AppText>
      ) : null}

      {message.truncated ? (
        <AppText
          variant="footnote"
          tone="warning"
          style={{marginTop: spacing.xs}}
        >
          回答已达到长度上限，内容可能不完整。
        </AppText>
      ) : null}

      <CitationSources annotations={message.annotations} />

      {canCopy || (!isStreaming && message.status !== 'error') ? (
        <Animated.View
          entering={
            startedLive && !reduced
              ? FadeIn.duration(motion.duration.enter).easing(motion.easeOut)
              : undefined
          }
          style={[
            styles.actions,
            {
              marginTop: spacing.xs,
              // 图标按钮的触控区比字形大，向左抵消内边距，让图标与正文左缘对齐。
              marginLeft: (theme.iconSize.sm - theme.controlSize.touch) / 2,
              gap: spacing.xs,
            },
          ]}
        >
          {canCopy ? (
            <IconButton
              name={copied ? 'checkmark' : 'copy'}
              tone={copied ? 'accent' : 'secondary'}
              size="sm"
              accessibilityLabel={copied ? '已复制' : '复制回答'}
              onPress={handleCopy}
            />
          ) : null}
          {!isStreaming && message.status !== 'error' ? (
            <IconButton
              name="refresh"
              tone="secondary"
              size="sm"
              accessibilityLabel="重新生成回答"
              onPress={onRegenerate}
            />
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  announcement: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
  },
  retryRow: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    alignSelf: 'flex-start',
  },
});
