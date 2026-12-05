import React, {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import {parseDocument} from 'yaml';
import {AppText} from '../../primitives/AppText';
import {useTheme} from '../../theme/ThemeProvider';
import {CodeBlock} from './CodeBlock';

export type YamlMode = 'structure' | 'source';

interface YamlResult {
  structure?: string;
  error?: string;
}

function parseYaml(content: string): YamlResult {
  const document = parseDocument(content);
  if (document.errors.length > 0) {
    return {error: document.errors[0].message};
  }
  try {
    const value = JSON.stringify(document.toJS() ?? null, null, 2);
    return value === undefined
      ? {error: 'YAML 内容无法转换为结构。'}
      : {structure: value};
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'YAML 解析失败。',
    };
  }
}

export function YamlPreview({
  content,
  mode,
}: {
  content: string;
  mode: YamlMode;
}) {
  const {colors, spacing} = useTheme();
  const parsed = useMemo(() => parseYaml(content), [content]);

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
      <CodeBlock
        content={
          parsed.error || mode === 'source'
            ? content
            : (parsed.structure ?? content)
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
