import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import {
  emptyContent,
  loadContent,
  useContent,
} from '../../../features/reading/content';
import {useAnalysis} from '../../../features/reading/taskRuntime';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {ContentColumn} from '../../primitives/Screen';
import {showAlert} from '../../primitives/dialogStore';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {ReaderSidePage} from './ReaderSidePage';
import {SummaryDialog} from './SummaryDialog';

/**
 * 文章目录页：独立页面完整列出当前版本的章节。
 *
 * 打开和返回都不改变正文滚动位置，只有点章节才跳转。章节总结也在这里查看。
 */
export function ReaderContents({
  reader,
}: {
  reader: ReturnType<typeof useReader>;
}) {
  const {doc, jumpTo, setContentsOpen} = reader;
  const {colors, spacing, radius, controlSize} = useTheme();
  const content = useContent(state =>
    doc ? (state[doc.revision] ?? emptyContent) : emptyContent,
  );
  const [expanded, setExpanded] = useState<number>();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const running = useAnalysis(
    state =>
      state.progress?.revision === doc?.revision &&
      state.progress?.status === 'running',
  );
  const headings = useMemo(
    () =>
      doc
        ? doc.blocks.flatMap((block, index) =>
            block.level ? [{index, level: block.level, text: block.text}] : [],
          )
        : [],
    [doc],
  );
  /** 没有标题的文档以文档标题作为唯一条目，总结仍有位置显示。 */
  const rows = useMemo(
    () =>
      headings.length || !doc
        ? headings
        : [{index: 0, level: 1, text: doc.title}],
    [headings, doc],
  );
  const summaries = useMemo(() => {
    const map = new Map<number, (typeof content.items)[string]>();
    if (!doc) return map;
    for (const item of Object.values(content.items))
      if (item.kind === 'summary') map.set(item.range.first, item);
    return map;
  }, [content.items, doc]);
  useEffect(() => {
    if (doc)
      void loadContent(doc.revision).catch(() =>
        showAlert('无法加载章节总结', '请重新打开目录。'),
      );
  }, [doc]);
  if (!doc) return null;
  const close = () => setContentsOpen(false);
  // 返回键先关总结弹窗，再关目录页。
  const closeSide = () => {
    if (summaryOpen) setSummaryOpen(false);
    else close();
  };

  return (
    <ReaderSidePage
      title="文章目录"
      onClose={close}
      onRequestClose={closeSide}
      trailing={
        <Button
          label={running ? '总结中' : '整体总结'}
          size="sm"
          variant={running ? 'soft' : 'plain'}
          testID="summary-document"
          onPress={() => setSummaryOpen(true)}
        />
      }
    >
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
            {rows.map(item => {
              const summary = summaries.get(item.index);
              const open = expanded === item.index;
              return (
                <View key={item.index} style={{gap: spacing.xs}}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={'跳转到 ' + item.text}
                      testID="reader-contents-item"
                      onPress={() => jumpTo(item.index)}
                      style={({pressed}) => [
                        webPointer,
                        {
                          flex: 1,
                          minHeight: controlSize.touch,
                          justifyContent: 'center',
                          borderRadius: radius.md,
                          paddingVertical: spacing.sm,
                          paddingRight: spacing.md,
                          paddingLeft:
                            spacing.md +
                            Math.min(item.level - 1, 4) * spacing.md,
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
                  </View>
                  {summary ? (
                    <View
                      testID="reader-contents-summary"
                      style={{
                        marginLeft: spacing.md,
                        marginRight: spacing.xs,
                        marginBottom: spacing.sm,
                        padding: spacing.md,
                        gap: spacing.sm,
                        backgroundColor: colors.surfaceMuted,
                        borderRadius: radius.md,
                      }}
                    >
                      <AppText variant="footnote" tone="secondary">
                        章节总结 · {summary.model}
                      </AppText>
                      <AppText numberOfLines={open ? undefined : 4}>
                        {summary.text}
                      </AppText>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: spacing.sm,
                        }}
                      >
                        <Button
                          label={open ? '收起' : '展开全文'}
                          size="sm"
                          variant="plain"
                          testID="reader-summary-toggle"
                          onPress={() =>
                            setExpanded(open ? undefined : item.index)
                          }
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
            {!summaries.size ? (
              <AppText
                variant="footnote"
                tone="tertiary"
                style={{padding: spacing.lg}}
              >
                点右上角的「整体总结」生成全文总结；结果会显示在对应章节下方。
              </AppText>
            ) : null}
          </ContentColumn>
        </ScrollView>
      </View>
      {summaryOpen ? (
        <SummaryDialog doc={doc} onClose={() => setSummaryOpen(false)} />
      ) : null}
    </ReaderSidePage>
  );
}
