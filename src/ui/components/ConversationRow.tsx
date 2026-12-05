import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {Conversation} from '../../domain/chat/types';
import {formatRelativeTime, stripMarkdown} from '../../utils/text';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {IconButton} from '../primitives/IconButton';
import {webPointer} from '../primitives/interaction';

interface ConversationRowProps {
  conversation: Conversation;
  active: boolean;
  onPress: () => void;
  onOpenMenu: () => void;
}

function previewOf(conversation: Conversation): string | undefined {
  const last = conversation.messages[conversation.messages.length - 1];
  if (!last) {
    return undefined;
  }
  if (last.role === 'user') {
    return stripMarkdown(last.content);
  }
  if (last.status === 'streaming') {
    return '正在生成回答…';
  }
  const content = stripMarkdown(last.content);
  return content || undefined;
}

/** 抽屉里的对话行：标题 + 相对时间 + 一行摘要，长按打开操作菜单。 */
export function ConversationRow({
  conversation,
  active,
  onPress,
  onOpenMenu,
}: ConversationRowProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const preview = previewOf(conversation);

  return (
    <View
      style={[
        styles.row,
        {
          marginHorizontal: spacing.sm,
          marginBottom: spacing.xxs,
          borderRadius: theme.radius.md,
          backgroundColor: active ? colors.accentSoft : 'transparent',
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`对话：${conversation.title}`}
        accessibilityState={{selected: active}}
        delayLongPress={350}
        onPress={onPress}
        onLongPress={onOpenMenu}
        style={({pressed}) => [
          styles.select,
          webPointer,
          {
            backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
            borderRadius: theme.radius.md,
            minHeight: theme.controlSize.touch,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            gap: spacing.xxs,
          },
        ]}
      >
        <View style={[styles.titleRow, {gap: spacing.sm}]}>
          <AppText
            variant="label"
            numberOfLines={1}
            style={[styles.title, active ? {color: colors.accent} : null]}
          >
            {conversation.title}
          </AppText>
          {preview ? (
            <AppText variant="caption" tone="tertiary">
              {formatRelativeTime(conversation.updatedAt)}
            </AppText>
          ) : null}
        </View>
        {preview ? (
          <AppText variant="caption" tone="tertiary" numberOfLines={1}>
            {preview}
          </AppText>
        ) : null}
      </Pressable>
      <IconButton
        name="more"
        size="sm"
        accessibilityLabel={`更多操作：${conversation.title}`}
        onPress={onOpenMenu}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  select: {
    flex: 1,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    flex: 1,
  },
});
