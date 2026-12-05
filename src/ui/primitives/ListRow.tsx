import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type AccessibilityProps,
} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from './AppText';
import {webPointer} from './interaction';

export interface ListRowProps {
  label: string;
  description?: string;
  /** 右侧当前值，用于「模型 / deepseek-flash」这类只读展示。 */
  value?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  accessibilityRole?: AccessibilityProps['accessibilityRole'];
  accessibilityState?: AccessibilityProps['accessibilityState'];
  testID?: string;
}

/** 设置页的通用行：左侧文字（含说明），右侧值或控件。 */
export function ListRow({
  label,
  description,
  value,
  right,
  onPress,
  destructive = false,
  accessibilityRole = 'button',
  accessibilityState,
  testID,
}: ListRowProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;

  const content = (
    <>
      <View style={styles.textColumn}>
        <AppText
          variant="body"
          style={{color: destructive ? colors.danger : colors.text}}
        >
          {label}
        </AppText>
        {description ? (
          <AppText variant="footnote" tone="tertiary">
            {description}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText
          variant="label"
          tone="secondary"
          numberOfLines={1}
          style={styles.value}
        >
          {value}
        </AppText>
      ) : null}
      {right}
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} style={[styles.row, {paddingVertical: spacing.md}]}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={accessibilityState}
      testID={testID}
      aria-checked={accessibilityState?.checked}
      disabled={accessibilityState?.disabled}
      onPress={onPress}
      style={({pressed}) => [
        styles.row,
        webPointer,
        {
          paddingVertical: spacing.md,
          backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
        },
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 52,
  },
  textColumn: {
    flex: 1,
    gap: 2,
  },
  value: {
    flexShrink: 1,
    textAlign: 'right',
  },
});
