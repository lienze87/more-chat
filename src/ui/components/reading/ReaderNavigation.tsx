import React from 'react';
import {Keyboard, Pressable, View} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {Icon} from '../../primitives/Icon';
import {openActionMenu} from '../../primitives/dialogStore';
import {webPointer} from '../../primitives/interaction';
import {IconButton} from '../../primitives/IconButton';
import {PageHeader} from '../../primitives/Screen';
import {useAnalysis} from '../../../features/reading/taskRuntime';
import {useContent} from '../../../features/reading/content';
import {useTheme} from '../../theme/ThemeProvider';

export function ReaderNavigation({
  reader,
}: {
  reader: ReturnType<typeof useReader>;
}) {
  const {colors, spacing, radius, controlSize, iconSize} = useTheme();
  const {doc, wide, compact, ready, previous} = reader;
  const task = useAnalysis(state => state.progress);
  const pending = useContent(state =>
    doc ? state[doc.revision]?.pending.length : 0,
  );
  if (!doc) return null;
  const status =
    task?.revision === doc.revision && task.status === 'running'
      ? '处理中 ' + task.done + '/' + task.total
      : task?.revision === doc.revision && task.status === 'partial' && pending
        ? task.failed + ' 项待重试'
        : pending
          ? '待继续 ' + pending
          : '';
  function displayMenu() {
    Keyboard.dismiss();
    const modes = {
      expanded: '展开批注',
      collapsed: '折叠批注',
      hidden: '隐藏批注',
    } as const;
    openActionMenu(
      '阅读显示',
      [
        {text: '解析与总结', onPress: reader.analysis},
        ...(['expanded', 'collapsed', 'hidden'] as const).map(mode => ({
          text: modes[mode],
          selected: reader.noteMode === mode,
          onPress: () => reader.changeNoteMode(mode),
        })),
        ...(doc?.blocks.some(block => block.images || block.trailingImages)
          ? [
              {
                text: reader.showImages ? '隐藏插图' : '显示插图',
                onPress: () => reader.setShowImages(!reader.showImages),
              },
            ]
          : []),
        ...(reader.hasDiscussions
          ? [
              {
                text: reader.showDiscussions ? '隐藏讨论入口' : '显示讨论入口',
                onPress: () =>
                  reader.setShowDiscussions(!reader.showDiscussions),
              },
            ]
          : []),
      ],
      {message: doc?.title},
    );
  }
  const surface = {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    boxShadow: `0 2px ${spacing.md}px ${colors.shadow}`,
  };
  const button = wide ? undefined : surface;
  const size = wide || compact ? iconSize.md : iconSize.lg;
  const actions = (
    <>
      {wide ? (
        <IconButton
          name="more"
          testID="reader-display"
          accessibilityLabel="阅读显示"
          onPress={displayMenu}
        />
      ) : null}
      {previous ? (
        <IconButton
          name="returnPosition"
          tone="accent"
          accessibilityLabel="返回阅读位置"
          testID="reader-return"
          onPress={previous}
          style={button}
          iconSize={size}
        />
      ) : null}
      <IconButton
        name="annotations"
        accessibilityLabel="查看标注"
        testID="reader-marks"
        disabled={!ready}
        onPress={() => {
          Keyboard.dismiss();
          reader.setSheet({});
        }}
        style={button}
        iconSize={size}
      />
      <IconButton
        name="contents"
        accessibilityLabel="文章目录"
        disabled={!ready}
        testID={ready ? 'reader-contents' : undefined}
        onPress={() => {
          Keyboard.dismiss();
          reader.contents();
        }}
        style={button}
        iconSize={size}
      />
    </>
  );
  if (wide)
    return (
      <PageHeader
        title={status ? doc.title + ' · ' + status : doc.title}
        onBack={reader.close}
        trailing={actions}
      />
    );
  return (
    <View
      testID="reader-navigation"
      style={{flexDirection: 'row', alignItems: 'center', gap: spacing.sm}}
    >
      <IconButton
        name="close"
        tone="primary"
        accessibilityLabel="退出阅读"
        testID="page-back"
        onPress={reader.close}
        style={surface}
        iconSize={size}
      />
      <Pressable
        accessibilityRole="button"
        testID="reader-display"
        accessibilityLabel={['阅读显示', doc.title, status]
          .filter(Boolean)
          .join('，')}
        onPress={displayMenu}
        style={[
          webPointer,
          {
            flex: 1,
            minHeight: controlSize.touch,
            justifyContent: 'center',
            alignItems: 'center',
          },
        ]}
      >
        <View
          style={{
            ...surface,
            maxWidth: '100%',
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.xs,
            justifyContent: 'center',
            minHeight: controlSize.touch,
            paddingHorizontal: spacing.md,
          }}
        >
          <View style={{flexShrink: 1, alignItems: 'center'}}>
            <AppText
              variant={compact ? 'footnote' : 'label'}
              tone="secondary"
              numberOfLines={1}
              style={{flexShrink: 1}}
            >
              {doc.title}
            </AppText>
            {status ? (
              <AppText variant="footnote" numberOfLines={1}>
                {status}
              </AppText>
            ) : null}
          </View>
          <Icon name="more" size={iconSize.sm} tone="secondary" />
        </View>
      </Pressable>
      {actions}
    </View>
  );
}
