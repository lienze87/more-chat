import React, {useEffect, useState} from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {scheduleOnRN} from 'react-native-worklets';
import {useTheme} from '../theme/ThemeProvider';
import {layout, motion} from '../theme/tokens';
import {AppText} from './AppText';
import {Icon, type IconName} from './Icon';
import {IconButton} from './IconButton';
import {Divider} from './Divider';
import {webPointer} from './interaction';

export interface ActionSheetAction {
  key: string;
  label: string;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  /** 危险操作用红色文字，例如删除。 */
  destructive?: boolean;
  /** 当前选中项，例如排序方式，用强调色标记。 */
  selected?: boolean;
}

export interface ActionSheetProps {
  visible: boolean;
  title: string;
  description?: string;
  actions: readonly ActionSheetAction[];
  cancelText?: string;
  onClose: () => void;
}

/** 底部操作面板：纵向操作列表，底部保留取消和安全区。 */
export function ActionSheet({
  visible,
  title,
  description,
  actions,
  cancelText = '取消',
  onClose,
}: ActionSheetProps) {
  const theme = useTheme();
  const {colors, radius, spacing} = theme;
  const {bottom} = useSafeAreaInsets();
  const {height: windowHeight} = useWindowDimensions();
  const [rendered, setRendered] = useState(visible);
  const progress = useSharedValue(0);

  // 关闭动画期间需要保持挂载；同一组件的 render 阶段更新会立即重渲染。
  if (visible && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (!rendered) {
      return;
    }
    if (visible) {
      progress.value = withTiming(1, {
        duration: motion.duration.enter,
        easing: motion.easeOut,
      });
      return;
    }
    progress.value = withTiming(
      0,
      {duration: motion.duration.exit, easing: motion.easeOut},
      finished => {
        if (finished) {
          scheduleOnRN(setRendered, false);
        }
      },
    );
  }, [progress, rendered, visible]);

  const backdropStyle = useAnimatedStyle(() => ({opacity: progress.value}));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{translateY: (1 - progress.value) * windowHeight}],
  }));

  if (!rendered) {
    return null;
  }

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.root}>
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
          onPress={onClose}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          focusable={false}
          tabIndex={-1}
        />
        <Animated.View
          pointerEvents="box-none"
          style={[styles.sheetWrapper, sheetStyle]}
        >
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderTopLeftRadius: radius.lg,
                borderTopRightRadius: radius.lg,
                paddingBottom: bottom,
                maxHeight: windowHeight * 0.85,
              },
            ]}
          >
            <View
              style={[
                styles.header,
                {
                  paddingLeft: spacing.lg,
                  paddingRight: spacing.xs,
                },
              ]}
            >
              <AppText variant="title" style={styles.label}>
                {title}
              </AppText>
              <IconButton
                name="close"
                size="sm"
                accessibilityLabel="关闭"
                onPress={onClose}
              />
            </View>

            {description ? (
              <AppText
                variant="footnote"
                tone="secondary"
                style={{
                  paddingHorizontal: spacing.lg,
                  paddingBottom: spacing.md,
                }}
              >
                {description}
              </AppText>
            ) : null}

            <ScrollView
              bounces={false}
              style={styles.actionScroller}
              keyboardShouldPersistTaps="handled"
            >
              {actions.map((action, index) => (
                <React.Fragment key={action.key}>
                  {index > 0 ? <Divider inset={spacing.lg} /> : null}
                  <ActionRow action={action} onClose={onClose} />
                </React.Fragment>
              ))}
            </ScrollView>

            <View
              style={{
                height: spacing.sm,
                backgroundColor: colors.background,
              }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={cancelText}
              onPress={onClose}
              style={({pressed}) => [
                styles.cancel,
                webPointer,
                {
                  backgroundColor: pressed
                    ? colors.surfaceMuted
                    : colors.surface,
                  minHeight: theme.controlSize.touch,
                  paddingHorizontal: spacing.lg,
                  paddingVertical: spacing.md,
                },
              ]}
            >
              <AppText variant="body" tone="secondary">
                {cancelText}
              </AppText>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function ActionRow({
  action,
  onClose,
}: {
  action: ActionSheetAction;
  onClose: () => void;
}) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const disabled = action.disabled === true;
  const destructive = action.destructive === true;
  const selected = action.selected === true;
  const iconTone = destructive ? 'danger' : selected ? 'accent' : 'secondary';
  const labelColor = destructive
    ? colors.danger
    : selected
      ? colors.accent
      : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityState={{disabled, selected: action.selected}}
      disabled={disabled}
      onPress={() => {
        onClose();
        action.onPress();
      }}
      style={({pressed}) => [
        styles.actionRow,
        webPointer,
        {
          gap: spacing.md,
          minHeight: theme.controlSize.touch,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      {action.icon ? (
        <Icon name={action.icon} size={theme.iconSize.md} tone={iconTone} />
      ) : null}
      <AppText
        variant="body"
        style={[
          styles.label,
          {color: labelColor, fontWeight: selected ? '600' : '400'},
        ]}
      >
        {action.label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  sheetWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    width: '100%',
    maxWidth: layout.contentMaxWidth,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionScroller: {
    flexGrow: 0,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    flex: 1,
  },
  cancel: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
