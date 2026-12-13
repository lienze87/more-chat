import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type AccessibilityState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {createAnimatedComponent} from 'react-native-reanimated';
import {usePressScale} from '../hooks/usePressScale';
import {useTheme} from '../theme/ThemeProvider';
import {Icon, type IconName, type IconTone} from './Icon';
import {webPointer} from './interaction';

const AnimatedPressable = createAnimatedComponent(Pressable);

export type IconButtonSize = 'sm' | 'md';

export interface IconButtonProps {
  name: IconName;
  onPress: () => void;
  /** 必填：图标对读屏软件不可见，语义只能来自这里。 */
  accessibilityLabel: string;
  size?: IconButtonSize;
  /** 自定义图标尺寸，用于让图标与相邻文字的字号对齐。 */
  iconSize?: number;
  tone?: IconTone;
  variant?: 'plain' | 'filled';
  disabled?: boolean;
  accessibilityState?: AccessibilityState;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** 图标按钮：图标尺寸独立于触控区域。 */
export function IconButton({
  name,
  onPress,
  accessibilityLabel,
  size = 'md',
  iconSize,
  tone = 'secondary',
  variant = 'plain',
  disabled = false,
  accessibilityState,
  style,
  testID,
}: IconButtonProps) {
  const theme = useTheme();
  const {colors, radius, controlSize} = theme;
  const glyphSize =
    iconSize ?? (size === 'sm' ? theme.iconSize.sm : theme.iconSize.md);
  const {animatedStyle, onPressIn, onPressOut} = usePressScale(0.94);

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{disabled, ...accessibilityState}}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.base,
        webPointer,
        {
          width: controlSize.touch,
          height: controlSize.touch,
          borderRadius: radius.md,
          backgroundColor: 'transparent',
          opacity: disabled && variant === 'plain' ? 0.45 : 1,
        },
        animatedStyle,
        style,
      ]}
    >
      {variant === 'filled' ? (
        <View
          style={[
            styles.base,
            {
              width: controlSize.compactCircle,
              height: controlSize.compactCircle,
              borderRadius: radius.pill,
              backgroundColor: disabled
                ? colors.controlDisabled
                : colors.accent,
            },
          ]}
        >
          <Icon
            name={name}
            size={glyphSize}
            color={disabled ? colors.textSecondary : colors.onAccent}
          />
        </View>
      ) : (
        <Icon name={name} size={glyphSize} tone={tone} />
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
