import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {ClientToolCall} from '../../domain/chat/types';
import {openExternalUrl} from '../../adapters/platform/linking';
import {hostOf} from '../../utils/url';
import {presentWebToolCall} from './webToolPresentation';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Card} from '../primitives/Card';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';

interface WebToolCardProps {
  call: ClientToolCall;
  /** 由外层容器提供底色与分割线时使用无卡片样式。 */
  flush?: boolean;
}

/** 网页工具步骤：联网搜索 / 阅读网页，附带可点击的来源列表。 */
export function WebToolCard({call, flush = false}: WebToolCardProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const {title, detail, sources} = presentWebToolCall(call);
  const visibleSources = sources.slice(0, 4);
  const failed = call.status === 'failed';
  const running = call.status === 'running';

  const body = (
    <>
      <View style={styles.header}>
        <Icon name="globe" size={theme.iconSize.sm} tone="accent" />
        <AppText variant="label" numberOfLines={2} style={styles.title}>
          {title}
        </AppText>
        <AppText variant="caption" tone={failed ? 'danger' : 'tertiary'}>
          {failed ? '失败' : running ? '进行中' : '已完成'}
        </AppText>
      </View>
      {detail ? (
        <AppText
          variant="caption"
          tone="secondary"
          numberOfLines={2}
          style={styles.detail}
        >
          {detail}
        </AppText>
      ) : null}
      {failed && call.error ? (
        <AppText variant="caption" tone="danger" numberOfLines={3}>
          {call.error}
        </AppText>
      ) : null}
      {visibleSources.length > 0 ? (
        <View
          style={[
            styles.sources,
            {
              borderTopColor: colors.border,
              gap: spacing.xs,
              paddingTop: spacing.sm,
              marginTop: spacing.sm,
            },
          ]}
        >
          {visibleSources.map(source => (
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
                style={[styles.sourceDot, {backgroundColor: colors.accent}]}
              />
              <AppText
                variant="caption"
                tone="secondary"
                numberOfLines={2}
                style={styles.sourceTitle}
              >
                {source.title || source.url}
              </AppText>
              <AppText
                variant="caption"
                tone="tertiary"
                numberOfLines={1}
                style={styles.sourceSite}
              >
                {source.siteName || hostOf(source.url)}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );

  // flush：外层（过程折叠面板）已提供弱底色和分割线，这里不再套卡片。
  if (flush) {
    return (
      <View
        testID={`web-tool-${call.name}`}
        style={{
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          gap: spacing.xs,
        }}
      >
        {body}
      </View>
    );
  }

  return (
    <Card
      variant="muted"
      testID={`web-tool-${call.name}`}
      style={[
        styles.container,
        {
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          gap: spacing.xs,
        },
      ]}
    >
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    flex: 1,
  },
  detail: {
    marginTop: 4,
  },
  sources: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sourceDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  sourceTitle: {
    flex: 1,
  },
  sourceSite: {
    maxWidth: 90,
  },
});
