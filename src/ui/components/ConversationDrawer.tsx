import React, {useEffect, useMemo, useState} from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {scheduleOnRN} from 'react-native-worklets';
import {CHAT_LIMITS} from '../../config/appConfig';
import type {Conversation} from '../../domain/chat/types';
import {
  sortConversationsByRecency,
  useChatStore,
} from '../../features/chat/chatRuntime';
import {
  fallbackTitle,
  formatRelativeTime,
  stripMarkdown,
} from '../../utils/text';
import {AppText} from '../primitives/AppText';
import {Divider} from '../primitives/Divider';
import {openActionMenu, openPrompt} from '../primitives/dialogStore';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {webPointer} from '../primitives/interaction';
import {useTheme} from '../theme/ThemeProvider';
import {motion} from '../theme/tokens';

interface ConversationDrawerProps {
  visible: boolean;
  activeId: string | null;
  onClose: () => void;
  onSelect: (conversationId: string) => void;
  onDelete: (conversationId: string) => void;
  onRename: (conversationId: string, title: string) => void;
  onClearMessages: (conversationId: string) => void;
  onOpenLibrary: () => void;
  onOpenFiles: () => void;
  onOpenSettings: () => void;
}

function confirm(
  title: string,
  message: string,
  label: string,
  action: () => void,
) {
  openActionMenu(
    title,
    [{text: label, style: 'destructive', onPress: action}],
    {
      message,
      tone: 'danger',
    },
  );
}

/**
 * 首页左侧抽屉：对话列表，以及底部的文件与设置入口。
 *
 * Skill 是 `skills/` 下的普通文件，没有独立入口，从文件页进入。
 * 新建对话在首页右上角；抽屉只负责切换与整理已有对话。
 *
 * 不使用 `Modal`：抽屉需要在应用内层级里，这样全局对话框与重命名弹窗
 * 天然盖在它上面，也避免原生多 Modal 叠加时的展示顺序问题。
 */
export function ConversationDrawer({
  visible,
  activeId,
  onClose,
  onSelect,
  onDelete,
  onRename,
  onClearMessages,
  onOpenLibrary,
  onOpenFiles,
  onOpenSettings,
}: ConversationDrawerProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const insets = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const panelWidth = Math.min(width * 0.86, 360);

  const conversations = useChatStore(state => state.conversations);
  const sorted = useMemo(
    () => sortConversationsByRecency(conversations),
    [conversations],
  );

  const progress = useSharedValue(visible ? 1 : 0);
  const [rendered, setRendered] = useState(visible);

  // 打开时立即挂载，关闭时等滑出动画结束再卸载（动画回调里 setState 是允许的）。
  if (visible && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (!visible) {
      progress.value = withTiming(
        0,
        {duration: motion.duration.exit, easing: motion.easeOut},
        finished => {
          if (finished) {
            scheduleOnRN(setRendered, false);
          }
        },
      );
      return;
    }
    progress.value = withTiming(1, {
      duration: motion.duration.enter,
      easing: motion.easeOut,
    });
  }, [progress, visible]);

  const backdropStyle = useAnimatedStyle(() => ({opacity: progress.value}));
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{translateX: -(1 - progress.value) * panelWidth}],
  }));

  const openConversationMenu = (conversation: Conversation) => {
    // 兜底标题是截断结果：重命名时用首条消息重建，避免输入框带旧数据的省略号。
    const firstUserMessage = conversation.messages.find(
      message => message.role === 'user',
    )?.content;
    const renameSeed =
      conversation.titleSource === 'fallback' && firstUserMessage
        ? fallbackTitle(firstUserMessage)
        : conversation.title;
    openActionMenu(conversation.title, [
      {
        text: '重命名',
        onPress: () =>
          openPrompt({
            title: '重命名对话',
            prompt: {
              label: '对话标题',
              initialValue: renameSeed,
              placeholder: '输入对话标题',
              maxLength: CHAT_LIMITS.maxTitleInputLength,
              onSubmit: value => onRename(conversation.id, value),
            },
          }),
      },
      {
        text: '清空消息',
        onPress: () =>
          confirm(
            '清空消息',
            `将清空「${conversation.title}」的全部消息，无法恢复。`,
            '清空',
            () => onClearMessages(conversation.id),
          ),
      },
      {
        text: '删除对话',
        style: 'destructive',
        onPress: () =>
          confirm(
            '删除对话',
            `将永久删除「${conversation.title}」，无法恢复。`,
            '删除',
            () => onDelete(conversation.id),
          ),
      },
    ]);
  };

  if (!rendered) {
    return null;
  }

  const content = (
    <View style={styles.overlay} pointerEvents="box-none">
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {backgroundColor: colors.overlay},
          backdropStyle,
        ]}
      />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        focusable={false}
        tabIndex={-1}
        onPress={onClose}
      />
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.panel,
          {
            width: panelWidth,
            backgroundColor: colors.surface,
            borderTopRightRadius: theme.radius.xl,
            borderBottomRightRadius: theme.radius.xl,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
          panelStyle,
        ]}
      >
        <View
          style={[
            styles.brand,
            {
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.xs,
              gap: spacing.sm,
            },
          ]}
        >
          <AppText variant="title" style={styles.heading}>
            对话
          </AppText>
          <IconButton
            name="close"
            accessibilityLabel="关闭对话列表"
            onPress={onClose}
          />
        </View>

        <Divider />

        <FlatList
          data={sorted}
          keyExtractor={item => item.id}
          style={styles.flex}
          contentContainerStyle={[
            styles.listContent,
            {paddingVertical: spacing.sm},
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={{padding: spacing.xxl}}>
              <AppText variant="footnote" tone="tertiary" align="center">
                还没有对话
              </AppText>
            </View>
          }
          renderItem={({item}) => {
            const last = item.messages[item.messages.length - 1];
            const preview = last
              ? last.role === 'user'
                ? stripMarkdown(last.content)
                : last.status === 'streaming'
                  ? '正在生成回答…'
                  : stripMarkdown(last.content) || undefined
              : undefined;
            const active = item.id === activeId;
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
                  accessibilityLabel={`对话：${item.title}`}
                  accessibilityState={{selected: active}}
                  delayLongPress={350}
                  onPress={() => onSelect(item.id)}
                  onLongPress={() => openConversationMenu(item)}
                  style={({pressed}) => [
                    styles.select,
                    webPointer,
                    {
                      backgroundColor: pressed
                        ? colors.surfaceMuted
                        : 'transparent',
                      borderRadius: theme.radius.md,
                      minHeight: theme.controlSize.touch,
                      paddingHorizontal: spacing.sm,
                      paddingVertical: spacing.md,
                      gap: spacing.xxs,
                    },
                  ]}
                >
                  <View style={[styles.titleRow, {gap: spacing.sm}]}>
                    <AppText
                      variant="body"
                      numberOfLines={1}
                      style={[
                        styles.title,
                        active ? {color: colors.accent} : null,
                      ]}
                    >
                      {item.title}
                    </AppText>
                    {preview ? (
                      <AppText variant="caption" tone="tertiary">
                        {formatRelativeTime(item.updatedAt)}
                      </AppText>
                    ) : null}
                  </View>
                  {preview ? (
                    <AppText
                      variant="footnote"
                      tone="secondary"
                      numberOfLines={1}
                    >
                      {preview}
                    </AppText>
                  ) : null}
                </Pressable>
                <IconButton
                  name="more"
                  size="sm"
                  accessibilityLabel={`更多操作：${item.title}`}
                  onPress={() => openConversationMenu(item)}
                />
              </View>
            );
          }}
        />

        <Divider />

        {(
          [
            {
              label: '资料库',
              accessibilityLabel: '打开资料库',
              testID: 'drawer-library',
              icon: 'book',
              onPress: onOpenLibrary,
            },
            {
              label: '文件',
              accessibilityLabel: '打开文件',
              testID: 'drawer-files',
              icon: 'folder',
              onPress: onOpenFiles,
            },
            {
              label: '设置',
              accessibilityLabel: '打开设置',
              testID: 'drawer-settings',
              icon: 'settings',
              onPress: onOpenSettings,
            },
          ] as const
        ).map(({label, accessibilityLabel, testID, icon, onPress}) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            testID={testID}
            onPress={onPress}
            style={({pressed}) => [
              styles.footerRow,
              webPointer,
              {
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.md,
                gap: spacing.md,
                backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
              },
            ]}
          >
            <Icon name={icon} size={theme.iconSize.lg} tone="secondary" />
            <AppText variant="body" style={styles.footerLabel}>
              {label}
            </AppText>
            <Icon
              name="chevronRight"
              size={theme.iconSize.sm}
              tone="tertiary"
            />
          </Pressable>
        ))}
      </Animated.View>
    </View>
  );

  return Platform.OS === 'web' ? (
    <Modal visible transparent onRequestClose={onClose}>
      {content}
    </Modal>
  ) : (
    content
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  flex: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heading: {
    flex: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerLabel: {
    flex: 1,
  },
  row: {flexDirection: 'row', alignItems: 'center'},
  select: {flex: 1, justifyContent: 'center'},
  titleRow: {flexDirection: 'row', alignItems: 'center'},
  title: {flex: 1, fontWeight: '500'},
});
