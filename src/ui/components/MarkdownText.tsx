import {readLocalImage} from '../../features/extensions/appFiles';
import {Formula} from './Formula';
import {markdown as markdownItInstance} from '../../features/reading/math';
import React, {memo, useMemo} from 'react';
import {Image, ScrollView, Text, View} from 'react-native';
import Markdown, {
  parser,
  renderRules,
  type ASTNode,
  type MarkdownProps,
  type RenderFunction,
  type RenderRules,
} from 'react-native-markdown-display';
import {openExternalUrl} from '../../adapters/platform/linking';
import type {CitationAnnotation} from '../../domain/chat/types';
import {
  buildCitedMarkdown,
  citationNumberFromHref,
  isCitationHref,
} from '../../domain/chat/citations';
import {
  localFilePathFromHref,
  toLocalFileLink,
} from '../../features/extensions/filePaths';
import {useTheme} from '../theme/ThemeProvider';
import type {Theme} from '../theme/tokens';

interface MarkdownTextProps {
  source?: string;
  content: string;
  references?: Map<string, {label: string; jump: () => void}>;
  annotations?: CitationAnnotation[];
  /** 文件内可打开同目录链接，对话中需提供完整应用内路径。 */
  onOpenPath?: (path: string) => void;
}

// The renderer accepts an AST as children, but the library types only declare React children.
const MarkdownAst = Markdown as React.ComponentType<
  MarkdownProps & {children: ASTNode[]}
>;
const parseAst = parser as unknown as (
  source: string,
  render: (nodes: ASTNode[]) => ASTNode[],
  markdownIt: typeof markdownItInstance,
) => ASTNode[];

function assignNodeKeys(nodes: ASTNode[]): ASTNode[] {
  for (const [index, node] of nodes.entries()) {
    // Keys are scoped to siblings. Appending text keeps preceding native views mounted.
    node.key = `${node.type}-${index}`;
    assignNodeKeys(node.children);
  }
  return nodes;
}

const isExternalHref = (href: string) =>
  /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href);

const scrollCode =
  (render: RenderFunction): RenderFunction =>
  (node, children, parents, styles, inheritedStyles) => (
    <ScrollView key={node.key} horizontal keyboardShouldPersistTaps="handled">
      {render(node, children, parents, styles, inheritedStyles)}
    </ScrollView>
  );

function LocalImage({path, alt}: {path: string; alt: string}) {
  const [uri, setUri] = React.useState<string>();
  const [ratio, setRatio] = React.useState(1);
  React.useEffect(() => {
    let active = true;
    void readLocalImage(path)
      .then(value => {
        if (active) setUri(value);
        return value;
      })
      .catch(() => {
        if (active) setUri(undefined);
      });
    return () => {
      active = false;
    };
  }, [path]);
  return uri ? (
    <Image
      source={{uri}}
      accessibilityLabel={alt}
      resizeMode="contain"
      style={{width: '100%', aspectRatio: ratio}}
      onLoad={({nativeEvent: {source}}) => {
        if (source.height) setRatio(source.width / source.height);
      }}
      onError={() => setUri(undefined)}
    />
  ) : (
    <Text>{alt || path}</Text>
  );
}

const createRules = (
  citationColor: string,
  onOpenPath?: (path: string) => void,
  references?: Map<string, {label: string; jump: () => void}>,
  source?: string,
): RenderRules => ({
  image: (node, children, parents, styles, ...args) => {
    const path = localFilePathFromHref(node.attributes.src, source);
    if (path)
      return (
        <LocalImage
          key={node.key + path}
          path={path}
          alt={node.attributes.alt}
        />
      );
    return renderRules.image!(node, children, parents, styles, ...args);
  },
  tex: node => <Formula key={node.key} source={node.content} />,
  body: (node, children, parents, styles) =>
    renderRules.body!({...node, key: 'body'}, children, parents, styles),
  code_block: scrollCode(renderRules.code_block!),
  fence: scrollCode(renderRules.fence!),
  code_inline: (node, children, parents, styles) => {
    const path = onOpenPath
      ? toLocalFileLink(node.content ?? '', source)
      : null;
    if (path && onOpenPath) {
      return (
        <Text
          key={node.key}
          accessibilityRole="link"
          accessibilityLabel={`打开文件 ${path}`}
          suppressHighlighting
          onPress={() => onOpenPath(path)}
          style={[
            styles.code_inline,
            {color: citationColor, textDecorationLine: 'underline'},
          ]}
        >
          {node.content}
        </Text>
      );
    }
    return renderRules.code_inline!(node, children, parents, styles);
  },
  table: (node, children, parents, styles) => {
    const columns = node.children[0]?.children[0]?.children.length ?? 1;
    return (
      <ScrollView
        key={node.key}
        horizontal
        contentContainerStyle={{flexGrow: 1}}
      >
        <View style={{minWidth: columns * 112, flexGrow: 1}}>
          {renderRules.table?.(node, children, parents, styles)}
        </View>
      </ScrollView>
    );
  },
  link: (
    node: {key: string; attributes?: {href?: string}},
    children: React.ReactNode[],
  ) => {
    const href = node.attributes?.href;
    if (href?.startsWith('morechat-ref:')) {
      const reference = references?.get(href.slice('morechat-ref:'.length));
      if (!reference) return <Text key={node.key}>{children}</Text>;
      return (
        <Text
          key={node.key}
          accessibilityRole="link"
          style={{color: citationColor, textDecorationLine: 'underline'}}
          onPress={reference.jump}
        >
          {reference.label}
        </Text>
      );
    }
    if (isCitationHref(href) && href) {
      return (
        <Text
          key={node.key}
          suppressHighlighting
          style={{
            color: citationColor,
            fontSize: 11,
            lineHeight: 20,
          }}
        >
          {`[${citationNumberFromHref(href)}]`}
        </Text>
      );
    }
    const path =
      onOpenPath && href ? localFilePathFromHref(href, source) : null;
    if (path && onOpenPath) {
      return (
        <Text
          key={node.key}
          accessibilityRole="link"
          accessibilityLabel={`打开文件 ${path}`}
          suppressHighlighting
          style={{
            color: citationColor,
            textDecorationLine: 'underline',
          }}
          onPress={() => onOpenPath(path)}
        >
          {children}
        </Text>
      );
    }
    if (!href || !isExternalHref(href)) {
      return <Text key={node.key}>{children}</Text>;
    }
    return (
      <Text
        key={node.key}
        accessibilityRole="link"
        suppressHighlighting
        style={{
          color: citationColor,
          textDecorationLine: 'underline',
        }}
        onPress={() => openExternalUrl(href)}
      >
        {children}
      </Text>
    );
  },
  blocklink: (node, children, parents, styles) =>
    renderRules.blocklink!(node, children, parents, styles, (href: string) => {
      const path = onOpenPath ? localFilePathFromHref(href, source) : null;
      if (path && onOpenPath) {
        onOpenPath(path);
      } else if (isExternalHref(href)) {
        openExternalUrl(href);
      }
      return false;
    }),
});

export const MarkdownText = memo(function MarkdownText({
  content,
  annotations,
  source,
  references,
  onOpenPath,
}: MarkdownTextProps) {
  const theme = useTheme();
  const {markdown} = useMemo(
    () => buildCitedMarkdown(content, annotations),
    [content, annotations],
  );
  const nodes = useMemo(
    () => parseAst(markdown, assignNodeKeys, markdownItInstance),
    [markdown],
  );
  const markdownStyles = useMemo(() => createStyles(theme), [theme]);

  const rules = useMemo(
    () => createRules(theme.colors.citation, onOpenPath, references, source),
    [theme.colors.citation, onOpenPath, references, source],
  );

  return (
    <MarkdownAst
      style={markdownStyles}
      rules={rules}
      markdownit={markdownItInstance}
    >
      {nodes}
    </MarkdownAst>
  );
});

function createStyles(theme: Theme) {
  const {colors, spacing: s, radius: r} = theme;
  const code = {
    backgroundColor: colors.codeBackground,
    color: colors.codeText,
    fontFamily: 'monospace',
    fontSize: 13,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: r.md,
    padding: s.md,
    marginVertical: s.sm,
  };
  const heading = {
    color: colors.text,
    fontWeight: '700' as const,
    marginTop: s.md,
    marginBottom: s.sm,
  };
  return {
    body: {color: colors.text, ...theme.typography.body},
    paragraph: {marginTop: 0, marginBottom: s.sm},
    heading1: {...heading, fontSize: 21, lineHeight: 28},
    heading2: {...heading, fontSize: 18, lineHeight: 25, marginBottom: s.xs},
    heading3: {
      ...heading,
      fontSize: 16,
      lineHeight: 23,
      fontWeight: '600' as const,
      marginTop: s.sm,
      marginBottom: s.xs,
    },
    heading4: {color: colors.text, fontSize: 15, fontWeight: '600' as const},
    heading5: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '600' as const,
    },
    heading6: {
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '600' as const,
    },
    strong: {fontWeight: '700' as const, color: colors.text},
    em: {fontStyle: 'italic' as const},
    link: {color: colors.citation},
    blockquote: {
      backgroundColor: colors.surfaceMuted,
      borderLeftColor: colors.accent,
      borderLeftWidth: 3,
      paddingHorizontal: s.md,
      paddingVertical: s.sm,
      borderRadius: r.sm,
      marginVertical: s.sm,
    },
    code_inline: {
      backgroundColor: colors.codeBackground,
      color: colors.codeText,
      fontFamily: 'monospace',
      fontSize: 13,
      borderRadius: 4,
      paddingHorizontal: 5,
      paddingVertical: 1,
    },
    code_block: code,
    fence: code,
    bullet_list: {marginVertical: s.xs},
    ordered_list: {marginVertical: s.xs},
    list_item: {marginBottom: s.xs},
    bullet_list_icon: {color: colors.textSecondary, marginRight: s.xs},
    ordered_list_icon: {color: colors.textSecondary, marginRight: s.xs},
    table: {
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: r.sm,
      marginVertical: s.sm,
    },
    thead: {backgroundColor: colors.surfaceMuted},
    th: {color: colors.text, fontWeight: '600' as const, padding: s.sm},
    td: {color: colors.text, padding: s.sm},
    tr: {borderBottomColor: colors.border, borderBottomWidth: 1},
    hr: {backgroundColor: colors.border, height: 1, marginVertical: s.md},
    image: {borderRadius: r.md},
  };
}
