import React, {useMemo} from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {ContentColumn} from '../../primitives/Screen';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {ReaderSidePage} from './ReaderSidePage';

/**
 * 文章目录页：独立页面完整列出当前版本的章节。
 *
 * 打开和返回都不改变正文滚动位置，只有点章节才跳转。
 */
export function ReaderContents({
  reader,
}: {
  reader: ReturnType<typeof useReader>;
}) {
  const {doc, jumpTo, setContentsOpen} = reader;
  const {colors, spacing, radius, controlSize} = useTheme();
  const headings = useMemo(
    () =>
      doc
        ? doc.blocks.flatMap((block, index) =>
            block.level ? [{index, level: block.level, text: block.text}] : [],
          )
        : [],
    [doc],
  );
  /** 没有标题的文档以文档标题作为唯一条目。 */
  const rows = useMemo(
    () =>
      headings.length || !doc
        ? headings
        : [{index: 0, level: 1, text: doc.title}],
    [headings, doc],
  );
  if (!doc) return null;
  const close = () => setContentsOpen(false);
  return (
    <ReaderSidePage title="文章目录" onClose={close}>
      <View testID="reader-contents-panel" style={{flex: 1}}>
        <ScrollView
          contentContainerStyle={{paddingVertical: spacing.md}}
          showsVerticalScrollIndicator={false}
        >
          <ContentColumn
            style={{paddingHorizontal: spacing.md, gap: spacing.xxs}}
          >
            {rows[0]?.text !== doc.title ? (
              <AppText
                variant="footnote"
                tone="secondary"
                style={{
                  paddingHorizontal: spacing.md,
                  paddingBottom: spacing.sm,
                }}
              >
                {doc.title}
              </AppText>
            ) : null}
            {rows.map(item => (
              <Pressable
                key={item.index}
                accessibilityRole="button"
                accessibilityLabel={'跳转到 ' + item.text}
                testID="reader-contents-item"
                onPress={() => jumpTo(item.index)}
                style={({pressed}) => [
                  webPointer,
                  {
                    minHeight: controlSize.touch,
                    justifyContent: 'center',
                    borderRadius: radius.md,
                    paddingVertical: spacing.sm,
                    paddingRight: spacing.md,
                    paddingLeft:
                      spacing.md + Math.min(item.level - 1, 4) * spacing.md,
                    backgroundColor: pressed
                      ? colors.surfaceMuted
                      : 'transparent',
                  },
                ]}
              >
                <AppText
                  variant={item.level <= 2 ? 'body' : 'footnote'}
                  tone={item.level <= 2 ? 'primary' : 'secondary'}
                >
                  {item.text}
                </AppText>
              </Pressable>
            ))}
          </ContentColumn>
        </ScrollView>
      </View>
    </ReaderSidePage>
  );
}
