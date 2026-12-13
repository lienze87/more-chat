import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, View} from 'react-native';
import type {ClientToolCall} from '../../domain/chat/types';
import {openExternalUrl} from '../../adapters/platform/linking';
import {
  parseToolArguments,
  summarizeParsedArguments,
} from '../../domain/chat/toolCall';
import {pathFromToolArguments} from '../../features/extensions/filePaths';
import {downloadReceipt} from '../../features/reading/download';
import {Button} from '../primitives/Button';
import {hostOf} from '../../utils/url';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Card} from '../primitives/Card';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';
import {isWebTool, presentWebToolCall} from './webToolPresentation';

export interface ToolCardProps {
  call: ClientToolCall;
  onOpenRevision?: (revision: string) => void;
  onOpenLibrary?: () => void;
  onOpenFile?: (path: string) => void;
  /** 由外层折叠容器提供底色与分割线时使用。 */
  flush?: boolean;
}

/** 客户端工具与网页工具共用一张卡片：框架、状态、路径和来源展示一致。 */
export function ToolCard({
  call,
  onOpenFile,
  onOpenRevision,
  onOpenLibrary,
  flush = false,
}: ToolCardProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const receipt = downloadReceipt(call);
  const download = call.name === 'download';
  const web = isWebTool(call.name);
  const document = call.name === 'document' || call.name === 'reader';
  const failed = call.status === 'failed';
  const running = call.status === 'running';
  const parsed = parseToolArguments(call);
  const args = document
    ? String(parsed?.query ?? '')
    : parsed
      ? summarizeParsedArguments(parsed)
      : call.argumentsText.trim();
  const path = parsed ? pathFromToolArguments(parsed) : null;
  const webPresentation = web ? presentWebToolCall(call) : undefined;

  if (receipt)
    return (
      <Card variant="muted" style={styles.card} testID="client-tool-download">
        <AppText variant="title">{receipt.title}</AppText>
        <AppText variant="footnote" tone="secondary">
          arXiv · {receipt.document_id.replace(/^arxiv:/, '')} · 已保存到资料库
        </AppText>
        <View style={{flexDirection: 'row', flexWrap: 'wrap'}}>
          {onOpenRevision ? (
            <Button
              label="打开原文"
              icon="book"
              testID="download-open"
              size="sm"
              variant="plain"
              onPress={() => onOpenRevision(receipt.revision_id)}
            />
          ) : null}
          {onOpenLibrary ? (
            <Button
              label="查看资料库"
              testID="download-library"
              size="sm"
              variant="plain"
              onPress={onOpenLibrary}
            />
          ) : null}
        </View>
      </Card>
    );
  const details =
    call.name === 'document' && call.status === 'completed'
      ? documentDetails(call.result)
      : [];
  const body = (
    <>
      <View style={styles.header}>
        <Icon
          name={
            download ? 'download' : document ? 'book' : web ? 'globe' : 'tool'
          }
          size={theme.iconSize.sm}
          tone="accent"
        />
        <AppText variant="label" numberOfLines={2} style={styles.title}>
          {download
            ? '下载论文'
            : document
              ? call.name === 'reader'
                ? '管理标注'
                : '查阅原文'
              : web
                ? webPresentation?.title
                : call.name || '工具调用'}
        </AppText>
        {running ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <AppText variant="caption" tone={failed ? 'danger' : 'tertiary'}>
            {failed ? '失败' : '已完成'}
          </AppText>
        )}
      </View>

      {web ? (
        <>
          {webPresentation?.detail ? (
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {webPresentation.detail}
            </AppText>
          ) : null}
          {failed && call.error ? (
            <AppText variant="caption" tone="danger" numberOfLines={3}>
              {call.error}
            </AppText>
          ) : null}
          {webPresentation?.sources.length ? (
            <View style={[styles.sources, {borderTopColor: colors.border}]}>
              {webPresentation.sources.slice(0, 4).map(source => (
                <Pressable
                  key={source.url}
                  accessibilityRole="link"
                  accessibilityLabel={source.title || source.url}
                  onPress={() => openExternalUrl(source.url)}
                  style={({pressed}) => [
                    styles.sourceRow,
                    webPointer,
                    {
                      minHeight: theme.controlSize.touch,
                      opacity: pressed ? 0.6 : 1,
                    },
                  ]}
                >
                  <View
                    style={[styles.dot, {backgroundColor: colors.accent}]}
                  />
                  <AppText
                    variant="caption"
                    tone="secondary"
                    numberOfLines={2}
                    style={styles.flex}
                  >
                    {source.title || source.url}
                  </AppText>
                  <AppText
                    variant="caption"
                    tone="tertiary"
                    numberOfLines={1}
                    style={styles.site}
                  >
                    {source.siteName || hostOf(source.url)}
                  </AppText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <>
          {args ? (
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {args}
            </AppText>
          ) : null}
          {details.map((line, index) => (
            <AppText key={index} variant="footnote" tone="secondary">
              {line}
            </AppText>
          ))}
          {path && onOpenFile ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`打开文件 ${path}`}
              onPress={() => onOpenFile(path)}
              style={({pressed}) => [
                styles.pathRow,
                webPointer,
                {
                  minHeight: theme.controlSize.touch,
                  gap: spacing.xs,
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              <Icon name="document" size={theme.iconSize.sm} tone="accent" />
              <AppText
                variant="footnote"
                tone="accent"
                numberOfLines={1}
                style={styles.flex}
              >
                {path}
              </AppText>
              <Icon
                name="chevronRight"
                size={theme.iconSize.sm}
                tone="tertiary"
              />
            </Pressable>
          ) : null}
          {failed ? (
            call.error ? (
              <AppText variant="caption" tone="danger" numberOfLines={3}>
                {call.error}
              </AppText>
            ) : null
          ) : !document && call.result ? (
            <AppText variant="caption" tone="tertiary" numberOfLines={4}>
              {call.result}
            </AppText>
          ) : null}
        </>
      )}
    </>
  );

  const content = (
    <View style={[styles.container, {gap: spacing.xs}]}>{body}</View>
  );
  const testID = `${web ? 'web' : 'client'}-tool-${call.name}`;
  return flush ? (
    <View testID={testID}>{content}</View>
  ) : (
    <Card variant="muted" testID={testID} style={styles.card}>
      {content}
    </Card>
  );
}

function documentDetails(result?: string) {
  if (!result) return [];
  try {
    const data = JSON.parse(result);
    if (Array.isArray(data.documents))
      return ['关联文档 ' + data.documents.length + ' 篇'];
    if (!Array.isArray(data.blocks)) return [];
    const lines: string[] = typeof data.title === 'string' ? [data.title] : [];
    if (!data.blocks.length) lines.push('未找到相关段落');
    for (const block of data.blocks) {
      if (!Number.isSafeInteger(block?.index)) continue;
      lines.push(
        'b' +
          block.index +
          ' · ' +
          (block.section || '正文') +
          ' — ' +
          String(block.text ?? '').slice(0, 100),
      );
    }
    return lines;
  } catch {
    return [];
  }
}
const styles = StyleSheet.create({
  container: {paddingHorizontal: 12, paddingVertical: 8},
  card: {marginBottom: 10},
  header: {flexDirection: 'row', alignItems: 'center', gap: 6},
  title: {flex: 1},
  flex: {flex: 1},
  site: {maxWidth: 90},
  sources: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    gap: 4,
    paddingTop: 8,
    marginTop: 8,
  },
  sourceRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
  dot: {width: 4, height: 4, borderRadius: 2},
  pathRow: {flexDirection: 'row', alignItems: 'center'},
});
