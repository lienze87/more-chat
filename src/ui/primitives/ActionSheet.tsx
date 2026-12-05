import React, {useEffect, useState} from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from './AppText';
import {Icon, type IconName} from './Icon';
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

/**
 * 底部操作面板，交互与布局参考 Vant 的 ActionSheet。
 *
 * - 从底部滑入，顶部圆角，底部铺满并避开系统手势区；
 * - 标题居中、右上角关闭；可选描述；
 * - 操作项横向排列并支持横向滚动，图标在上、文字在下，集中展示；
 * - 操作项与“取消”之间留一条背景色间隙；
 * - 点击遮罩、关闭按钮、取消或操作项都会关闭面板。
 */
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
  const [animation] = useState(() => new Animated.Value(0));

  // 关闭动画期间需要保持挂载；同一组件的 render 阶段更新会立即重渲染。
  if (visible && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (!rendered) {
      return;
    }
    if (visible) {
      Animated.timing(animation, {
        toValue: 1,
        duration: 220,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
      return;
    }
    let active = true;
    Animated.timing(animation, {
      toValue: 0,
      duration: 160,
      useNativeDriver: Platform.OS !== 'web',
    }).start(({finished}) => {
      if (active && finished) {
        setRendered(false);
      }
    });
    return () => {
      active = false;
    };
  }, [animation, rendered, visible]);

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
            {backgroundColor: colors.overlay, opacity: animation},
          ]}
        />
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`关闭${title}`}
        />
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.sheetWrapper,
            {
              transform: [
                {
                  translateY: animation.interpolate({
                    inputRange: [0, 1],
                    outputRange: [windowHeight, 0],
                  }),
                },
              ],
            },
          ]}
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
              },
            ]}
          >
            <View style={[styles.header, {paddingHorizontal: spacing.lg}]}>
              <AppText
                variant="title"
                align="center"
                numberOfLines={1}
                style={{paddingHorizontal: theme.controlSize.touch}}
              >
                {title}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭"
                hitSlop={8}
                onPress={onClose}
                style={({pressed}) => [
                  styles.close,
                  webPointer,
                  {opacity: pressed ? 0.6 : 1},
                ]}
              >
                <Icon name="close" size={theme.iconSize.xl} tone="tertiary" />
              </Pressable>
            </View>

            {description ? (
              <AppText
                variant="footnote"
                tone="secondary"
                align="center"
                style={{
                  paddingHorizontal: spacing.lg,
                  paddingBottom: spacing.md,
                }}
              >
                {description}
              </AppText>
            ) : null}

            <ScrollView
              horizontal
              bounces={false}
              showsHorizontalScrollIndicator={false}
              style={styles.actionScroller}
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                alignItems: 'flex-start',
                gap: spacing.lg,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.xs,
                paddingBottom: spacing.lg,
              }}
            >
              {actions.map(action => (
                <ActionTile
                  key={action.key}
                  action={action}
                  onClose={onClose}
                />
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

function ActionTile({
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
  const circleBackground = destructive
    ? colors.dangerSoft
    : selected
      ? colors.accentSoft
      : colors.surfaceMuted;
  const circleBorder = destructive
    ? colors.danger
    : selected
      ? colors.accentBorder
      : 'transparent';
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
        styles.tile,
        webPointer,
        {
          gap: spacing.xs,
          opacity: disabled ? 0.4 : pressed ? 0.72 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.tileIcon,
          {
            width: 52,
            height: 52,
            borderRadius: theme.radius.pill,
            backgroundColor: circleBackground,
            borderColor: circleBorder,
          },
        ]}
      >
        {action.icon ? (
          <Icon name={action.icon} size={theme.iconSize.xl} tone={iconTone} />
        ) : null}
      </View>
      <AppText
        variant="footnote"
        align="center"
        numberOfLines={1}
        style={{
          color: labelColor,
          fontWeight: selected ? '600' : '400',
        }}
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
    overflow: 'hidden',
  },
  header: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  actionScroller: {
    flexGrow: 0,
  },
  tile: {
    width: 68,
    alignItems: 'center',
  },
  tileIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  cancel: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
