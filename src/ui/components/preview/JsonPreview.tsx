import React, {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import {AppText} from '../../primitives/AppText';
import {useTheme} from '../../theme/ThemeProvider';
import {CodeBlock} from './CodeBlock';

export interface JsonPreviewProps {
  content: string;
}

interface ParseResult {
  formatted?: string;
  error?: string;
}

function parseJson(content: string): ParseResult {
  try {
    return {formatted: JSON.stringify(JSON.parse(content), null, 2)};
  } catch (error) {
    return {error: describeJsonError(content, error)};
  }
}

function describeJsonError(content: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : '请检查格式。';
  const match = /position (\d+)/i.exec(detail);
  if (!match) {
    return `JSON 解析失败：${detail}`;
  }
  const position = Number.parseInt(match[1], 10);
  const before = content.slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  return `JSON 解析失败：${detail}（第 ${line} 行，第 ${column} 列）`;
}

export function JsonPreview({content}: JsonPreviewProps) {
  const {colors, spacing} = useTheme();
  const parsed = useMemo(() => parseJson(content), [content]);

  return (
    <View style={styles.flex}>
      {parsed.error ? (
        <View
          style={{
            backgroundColor: colors.dangerSoft,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
          }}
        >
          <AppText variant="footnote" tone="danger">
            {parsed.error}
          </AppText>
        </View>
      ) : null}
      <CodeBlock content={parsed.formatted ?? content} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
