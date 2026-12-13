import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {layout} from '../theme/tokens';
import {useTheme} from '../theme/ThemeProvider';

/**
 * 页面内弹窗：遮罩、居中卡片和点击外部关闭。
 *
 * 全局对话框队列由 `DialogHost` 负责动画和键盘避让；页面内的自定义弹窗
 * 复用这里的宽度、圆角和遮罩，避免再写一套数值。
 */
export function DialogSurface({
  onDismiss,
  testID,
  children,
}: {
  onDismiss: () => void;
  testID?: string;
  children: React.ReactNode;
}) {
  const {colors, radius, spacing} = useTheme();
  return (
    <View
      testID={testID}
      accessibilityViewIsModal
      style={[styles.overlay, {backgroundColor: colors.overlay}]}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onDismiss}
        accessible={false}
      />
      <View
        pointerEvents="box-none"
        style={[styles.center, {padding: spacing.xxl}]}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderRadius: radius.xl,
              padding: spacing.xl,
              gap: spacing.md,
            },
          ]}
        >
          {children}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
    elevation: 30,
  },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: layout.dialogMaxWidth,
  },
});
