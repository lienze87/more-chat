import React from 'react';
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {createAnimatedComponent} from 'react-native-reanimated';
import {usePressScale} from '../hooks/usePressScale';
import {useTheme} from '../theme/ThemeProvider';
import type {ThemeColors} from '../theme/tokens';
import {AppText} from './AppText';
import {Icon, type IconName} from './Icon';
import {webPointer} from './interaction';

const AnimatedPressable = createAnimatedComponent(Pressable);

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'soft'
  | 'danger'
  | 'dangerSoft'
  | 'plain';

export type ButtonSize = 'sm' | 'md';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
}

/** 统一文本按钮的语义变体和触控尺寸。 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  disabled = false,
  fullWidth = false,
  style,
  accessibilityLabel,
  testID,
}: ButtonProps) {
  const theme = useTheme();
  const {colors, radius: r, spacing: s, controlSize} = theme;
  const palette = buttonPalette(variant, colors);
  const labelVariant = size === 'sm' ? 'footnote' : 'body';
  const iconSize = size === 'sm' ? theme.iconSize.sm : theme.iconSize.md;
  const {animatedStyle, onPressIn, onPressOut} = usePressScale(0.97);

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{disabled}}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.base,
        webPointer,
        {
          minHeight: controlSize.touch,
          minWidth: controlSize.touch,
          maxWidth: '100%',
          paddingVertical: s.sm,
          paddingHorizontal: size === 'sm' ? s.md : s.xl,
          borderRadius: r.md,
          backgroundColor: palette.background,
          borderWidth: palette.border ? StyleSheet.hairlineWidth : 0,
          borderColor: palette.border,
          opacity: disabled ? 0.45 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
        },
        animatedStyle,
        style,
      ]}
    >
      {icon ? (
        <Icon name={icon} size={iconSize} color={palette.foreground} />
      ) : null}
      <AppText
        variant={labelVariant}
        style={[styles.label, {color: palette.foreground}]}
      >
        {label}
      </AppText>
    </AnimatedPressable>
  );
}

function buttonPalette(variant: ButtonVariant, colors: ThemeColors) {
  switch (variant) {
    case 'secondary':
      return {
        background: colors.surface,
        foreground: colors.text,
        border: colors.border,
      };
    case 'plain':
      return {
        background: 'transparent',
        foreground: colors.accent,
        border: null,
      };
    case 'soft':
      return {
        background: colors.accentSoft,
        foreground: colors.accent,
        border: null,
      };
    case 'danger':
      return {
        background: colors.danger,
        foreground: colors.onAccent,
        border: null,
      };
    case 'dangerSoft':
      return {
        background: colors.dangerSoft,
        foreground: colors.danger,
        border: null,
      };
    case 'primary':
    default:
      return {
        background: colors.accent,
        foreground: colors.onAccent,
        border: null,
      };
  }
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  label: {
    flexShrink: 1,
    fontWeight: '600',
  },
});
