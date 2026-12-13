import React, {useMemo, useState} from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {parseDocument} from 'yaml';
import {AppText} from '../../primitives/AppText';
import {Icon} from '../../primitives/Icon';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {MarkdownText} from '../MarkdownText';

/** 给滚动内容预留的底部空间：让最后几行能滚到悬浮按钮上方。 */
export const PREVIEW_CONTENT_BOTTOM_SPACE = 88;

function PreviewScrollView({
  background,
  children,
}: {
  background: 'surface' | 'codeBackground';
  children: React.ReactNode;
}) {
  const {colors, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={{
        paddingBottom: bottom + PREVIEW_CONTENT_BOTTOM_SPACE,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{backgroundColor: colors[background], padding: spacing.md}}>
        {children}
      </View>
    </ScrollView>
  );
}

export function CodeBlock({content, error}: {content: string; error?: string}) {
  const {colors, spacing, typography} = useTheme();
  return (
    <View style={styles.flex}>
      {error ? (
        <View
          style={{
            backgroundColor: colors.dangerSoft,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
          }}
        >
          <AppText variant="footnote" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}
      <PreviewScrollView background="codeBackground">
        <Text
          selectable
          style={{
            color: colors.codeText,
            fontFamily: Platform.select({ios: 'Menlo', default: 'monospace'}),
            fontSize: typography.label.fontSize,
            lineHeight: typography.label.lineHeight + 1,
          }}
        >
          {content}
        </Text>
      </PreviewScrollView>
    </View>
  );
}

export function ImagePreview({uri, name}: {uri: string; name: string}) {
  const {colors, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        backgroundColor: colors.background,
        padding: spacing.md,
        paddingBottom: bottom + spacing.md,
      }}
    >
      {failed ? (
        <AppText variant="body" tone="secondary">
          无法显示这张图片。
        </AppText>
      ) : (
        <Image
          source={{uri}}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={name}
          onError={() => setFailed(true)}
        />
      )}
    </View>
  );
}

export function MarkdownPreview({
  source,
  content,
  onOpenPath,
}: {
  content: string;
  source?: string;
  onOpenPath?: (path: string) => void;
}) {
  return (
    <PreviewScrollView background="surface">
      <MarkdownText source={source} content={content} onOpenPath={onOpenPath} />
    </PreviewScrollView>
  );
}

function parseJson(content: string): {formatted?: string; error?: string} {
  try {
    return {formatted: JSON.stringify(JSON.parse(content), null, 2)};
  } catch (error) {
    const detail = error instanceof Error ? error.message : '请检查格式。';
    const match = /position (\d+)/i.exec(detail);
    if (!match) return {error: `JSON 解析失败：${detail}`};
    const position = Number.parseInt(match[1], 10);
    const before = content.slice(0, position);
    return {
      error: `JSON 解析失败：${detail}（第 ${before.split('\n').length} 行，第 ${
        position - before.lastIndexOf('\n')
      } 列）`,
    };
  }
}

export function JsonPreview({content}: {content: string}) {
  const parsed = useMemo(() => parseJson(content), [content]);
  return (
    <CodeBlock content={parsed.formatted ?? content} error={parsed.error} />
  );
}

function parseYaml(content: string): {structure?: string; error?: string} {
  const document = parseDocument(content);
  if (document.errors.length) return {error: document.errors[0].message};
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
  mode: 'structure' | 'source';
}) {
  const parsed = useMemo(() => parseYaml(content), [content]);
  return (
    <CodeBlock
      error={parsed.error}
      content={mode === 'source' ? content : (parsed.structure ?? content)}
    />
  );
}

export function PreviewModeToggle({
  textMode,
  onChange,
}: {
  textMode: boolean;
  onChange: (textMode: boolean) => void;
}) {
  const {colors, iconSize, radius, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={textMode ? '查看预览' : '查看文本'}
      accessibilityState={{selected: textMode}}
      onPress={() => onChange(!textMode)}
      style={({pressed}) => [
        styles.toggle,
        webPointer,
        {
          right: spacing.lg,
          bottom: bottom + spacing.lg,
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
  flex: {flex: 1},
  image: {width: '100%', height: '100%'},
  toggle: {
    position: 'absolute',
    zIndex: 10,
    elevation: 10,
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: {width: 0, height: 4},
  },
});
