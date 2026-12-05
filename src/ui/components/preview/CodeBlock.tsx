import React from 'react';
import {Platform, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {PREVIEW_CONTENT_BOTTOM_SPACE} from './PreviewModeToggle';
import {useTheme} from '../../theme/ThemeProvider';

export interface CodeBlockProps {
  content: string;
  selectable?: boolean;
}

/** 等宽文本容器：文本、JSON、YAML 和 HTML 源码共用。 */
export function CodeBlock({content, selectable = true}: CodeBlockProps) {
  const theme = useTheme();
  const {colors, spacing, typography} = theme;
  const {bottom} = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={{
        paddingBottom: bottom + PREVIEW_CONTENT_BOTTOM_SPACE,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={{
          backgroundColor: colors.codeBackground,
          padding: spacing.md,
        }}
      >
        <Text
          selectable={selectable}
          style={{
            color: colors.codeText,
            fontFamily: Platform.select({
              ios: 'Menlo',
              default: 'monospace',
            }),
            fontSize: typography.label.fontSize,
            lineHeight: typography.label.lineHeight + 1,
          }}
        >
          {content}
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
