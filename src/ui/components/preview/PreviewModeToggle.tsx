import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Icon} from '../../primitives/Icon';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';

/** 给滚动内容预留的底部空间：让最后几行能滚到悬浮按钮上方。 */
export const PREVIEW_CONTENT_BOTTOM_SPACE = 88;

export interface PreviewModeToggleProps {
  /** true 表示当前显示原始文本，按钮切换回结构化预览。 */
  textMode: boolean;
  onChange: (textMode: boolean) => void;
}

/**
 * 预览页右下角的模式切换按钮：同一个按钮用不同图标表示下一步动作。
 *
 * 结构化预览时显示代码图标（切到文本），文本模式时显示眼睛图标（切回预览）。
 */
export function PreviewModeToggle({
  textMode,
  onChange,
}: PreviewModeToggleProps) {
  const theme = useTheme();
  const {colors, iconSize, radius, spacing} = theme;
  const {bottom} = useSafeAreaInsets();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={textMode ? '查看预览' : '查看文本'}
      accessibilityState={{selected: textMode}}
      onPress={() => onChange(!textMode)}
      style={({pressed}) => [
        styles.button,
        webPointer,
        {
          right: spacing.lg,
          bottom: bottom + spacing.lg,
          width: 52,
          height: 52,
          borderRadius: radius.pill,
          backgroundColor: colors.surface,
          borderColor: colors.border,
          shadowColor: colors.shadow,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <Icon
        name={textMode ? 'eye' : 'code'}
        size={iconSize.lg}
        tone="primary"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    zIndex: 10,
    elevation: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: {width: 0, height: 4},
  },
});
