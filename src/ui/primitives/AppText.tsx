import React from 'react';
import {
  Text,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {typography, type ThemeColors} from '../theme/tokens';

export type TextVariant = keyof typeof typography;

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'accent'
  | 'danger'
  | 'warning'
  | 'citation'
  | 'userBubble';

const toneColor = {
  primary: 'text',
  secondary: 'textSecondary',
  tertiary: 'textTertiary',
  accent: 'accent',
  danger: 'danger',
  warning: 'warning',
  citation: 'citation',
  userBubble: 'userBubbleText',
} as const satisfies Record<TextTone, keyof ThemeColors>;

export function textToneColor(colors: ThemeColors, tone: TextTone): string {
  return colors[toneColor[tone]];
}

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
  style?: StyleProp<TextStyle>;
}

/** 统一文本组件：字号、行高、颜色全部来自设计令牌。 */
export function AppText({
  variant = 'body',
  tone = 'primary',
  align,
  style,
  children,
  ...rest
}: AppTextProps) {
  const theme = useTheme();
  return (
    <Text
      {...rest}
      style={[
        theme.typography[variant],
        {color: textToneColor(theme.colors, tone)},
        align ? {textAlign: align} : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}
