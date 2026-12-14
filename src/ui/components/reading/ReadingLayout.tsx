import React, {useEffect, useMemo, useState} from 'react';
import {
  Keyboard,
  Platform,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import {READING} from '../../../config/appConfig';
import {AppText} from '../../primitives/AppText';

import type {useReader} from '../../hooks/useReader';
import {ReaderNavigation} from './ReaderNavigation';
import {ContentColumn} from '../../primitives/Screen';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {ReaderFrame} from './ReaderFrame';
import {ReadingBar, ReadingExcerpt} from './ReadingBar';

interface Props {
  reader: ReturnType<typeof useReader>;
  ask?: (question: string) => void;
  focusInput: () => void;
  keyboardVisible: boolean;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export function ReadingLayout({
  reader,
  ask,
  focusInput,
  keyboardVisible,
  children,
  footer,
}: Props) {
  const {colors, spacing, radius, controlSize} = useTheme();
  const {doc, panel, setPanel, wide} = reader;
  const split = doc && wide;
  const [height, setHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const overlay = !!doc && !wide;
  const [dragHeight, setDragHeight] = useState<number>();
  const dragging = overlay && dragHeight !== undefined;
  const closed = overlay && panel === 'closed' && !dragging;
  const compact = closed && reader.compact && !reader.selection;
  const full = overlay && panel === 'full' && !dragging;
  const preview = closed && !compact && !reader.selection && !keyboardVisible;
  const grip = closed ? spacing.xxl : controlSize.touch;
  const minimum = footerHeight + grip;
  const restHeight =
    !overlay || panel === 'full'
      ? height
      : panel === 'half'
        ? Math.max(height / 2, minimum)
        : preview
          ? Math.max(height * READING.panelRatio, minimum + controlSize.touch)
          : minimum;
  // 紧凑时用工具栏下方和输入框上方的留白补足手柄热区。
  const gap = closed ? spacing.sm : spacing.lg;
  const handleDepth = compact ? controlSize.touch - gap : grip;
  const sheetHeight = dragHeight ?? restHeight;
  const toolbarStyle = {bottom: sheetHeight + gap};
  const handleStyle = {bottom: sheetHeight - handleDepth};
  const sheetStyle = {height: sheetHeight};
  // 操作栏悬浮在正文上，不参与遮挡计算；正文一直延伸到面板上缘。
  const covered =
    overlay && height ? Math.min(1, (sheetHeight + gap) / height) : 0;
  const showSelectionBar =
    !!doc && !!reader.selection && !full && !reader.sheet && !keyboardVisible;
  const scrollMode =
    !overlay ||
    full ||
    dragging ||
    keyboardVisible ||
    reader.selection ||
    reader.sheet
      ? null
      : panel === 'half'
        ? 'half'
        : compact
          ? 'compact'
          : 'default';
  const {post, ready} = reader;
  useEffect(() => {
    if (ready) post({covered, scrollMode});
  }, [ready, post, covered, scrollMode]);

  const drag = useMemo(() => {
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !wide && Math.abs(g.dy) > spacing.sm && Math.abs(g.dy) > Math.abs(g.dx),

      onPanResponderMove: (_, g) =>
        setDragHeight(
          Math.max(minimum, Math.min(height - spacing.xs, restHeight - g.dy)),
        ),
      onPanResponderTerminate: () => setDragHeight(undefined),
      onPanResponderRelease: (_, g) => {
        setDragHeight(undefined);
        if (Math.abs(g.dy) < spacing.xl && Math.abs(g.vy) < 0.5) return;
        if (g.dy > 0) {
          Keyboard.dismiss();
          setPanel(panel === 'full' && g.dy < height / 2 ? 'half' : 'closed');
        } else
          setPanel(panel === 'closed' && -g.dy < height / 2 ? 'half' : 'full');
      },
    });
  }, [
    wide,
    panel,
    setPanel,
    spacing.xs,
    spacing.sm,
    spacing.xl,
    minimum,
    height,
    restHeight,
  ]);
  return (
    <View
      style={{flex: 1, flexDirection: split ? 'row' : 'column'}}
      onLayout={event => {
        setHeight(event.nativeEvent.layout.height);
      }}
    >
      {doc ? (
        // 让正文视口保持稳定，面板只改变实际露出的区域。
        <View
          pointerEvents={full || dragging ? 'none' : 'auto'}
          accessibilityElementsHidden={!!full}
          importantForAccessibility={full ? 'no-hide-descendants' : 'auto'}
          style={
            split
              ? {flex: 1}
              : [
                  StyleSheet.absoluteFill,
                  {
                    // Web 的 hidden 仍允许焦点滚动外层，clip 只裁剪，不创建滚动容器。
                    overflow:
                      Platform.OS === 'web' ? ('clip' as 'hidden') : 'hidden',
                    bottom: height * covered,
                  },
                ]
          }
        >
          {split ? <ReaderNavigation reader={reader} /> : null}
          <View style={split ? {flex: 1} : {height, flexShrink: 0}}>
            <ReaderViewport
              reader={reader}
              ask={ask}
              showSelectionBar={showSelectionBar}
            />
          </View>
        </View>
      ) : null}
      {overlay ? (
        <View
          testID="reader-toolbar"
          collapsable={false}
          style={[
            {
              position: 'absolute',
              left: spacing.md,
              right: spacing.md,
              display: full || reader.sheet ? 'none' : 'flex',
            },
            toolbarStyle,
          ]}
        >
          {!reader.sheet && <ReaderNavigation reader={reader} />}
        </View>
      ) : null}
      <View
        testID={overlay ? 'reader-panel' : undefined}
        style={[
          overlay
            ? {
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                minHeight: minimum,
                maxHeight: '100%',
                borderTopLeftRadius: radius.xl,
                borderTopRightRadius: radius.xl,
                boxShadow: `0 -2px ${spacing.md}px ${colors.shadow}`,
              }
            : {flex: 1},
          overlay && sheetStyle,
          doc && {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderTopWidth: split ? 0 : StyleSheet.hairlineWidth,
            borderLeftWidth: split ? StyleSheet.hairlineWidth : 0,
          },
        ]}
      >
        {overlay ? (
          <View
            style={{
              height: grip,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: spacing.huge,
                height: spacing.xs,
                backgroundColor: colors.borderStrong,
                borderRadius: radius.pill,
              }}
            />
          </View>
        ) : null}
        {preview ? (
          <Pressable
            testID="reader-preview"
            accessibilityRole="button"
            accessibilityLabel="展开对话输入"
            onPress={() => {
              setPanel('half');
              requestAnimationFrame(focusInput);
            }}
            style={[
              webPointer,
              {
                flex: 1,
                marginBottom: footerHeight,
                minHeight: 0,
                justifyContent: 'center',
                paddingHorizontal: spacing.lg,
              },
            ]}
          >
            <AppText variant="footnote" tone="secondary" numberOfLines={1}>
              选中原文后，可以针对段落提问
            </AppText>
          </Pressable>
        ) : null}
        <View
          style={
            closed
              ? {display: 'none'}
              : overlay
                ? {
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: grip,
                    bottom: footerHeight,
                    overflow: 'hidden',
                  }
                : {flex: 1, minHeight: 0, overflow: 'hidden'}
          }
        >
          {children}
        </View>
        {/* 半屏进场时，长消息列表的首帧布局不能把输入框挤出屏幕。 */}
        <View
          style={
            overlay
              ? {position: 'absolute', left: 0, right: 0, bottom: 0}
              : undefined
          }
          onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}
        >
          {doc ? (
            <ContentColumn>
              <ReadingExcerpt
                reader={reader}
                focusInput={focusInput}
                compact={keyboardVisible}
              />
            </ContentColumn>
          ) : null}
          {footer}
        </View>
      </View>
      {overlay ? (
        <View
          {...drag.panHandlers}
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              height: controlSize.touch,
            },
            handleStyle,
          ]}
        >
          <Pressable
            testID="reader-panel-handle"
            accessibilityRole="button"
            accessibilityLabel={
              closed ? '展开阅读对话' : full ? '恢复半屏' : '收起阅读对话'
            }
            accessibilityHint="拖动调整高度，长按切换全屏"
            accessibilityState={{expanded: !closed}}
            onLongPress={() => setPanel(full ? 'half' : 'full')}
            onPress={() => {
              if (!closed) Keyboard.dismiss();
              setPanel(panel === 'half' ? 'closed' : 'half');
            }}
            style={[{flex: 1}, webPointer]}
          />
        </View>
      ) : null}
    </View>
  );
}

export function ReaderViewport({
  reader,
  ask,
  showSelectionBar,
}: Pick<Props, 'reader' | 'ask'> & {showSelectionBar: boolean}) {
  const {spacing, controlSize} = useTheme();
  const [height, setHeight] = useState(0);
  const {doc} = reader;
  if (!doc) return null;
  const selectionBox = reader.selectionBox;
  const selectionTop = selectionBox
    ? selectionBox.top > READING.selectionBar.topLimit
      ? selectionBox.top - READING.selectionBar.topOffset
      : Math.min(height - controlSize.touch, selectionBox.bottom + spacing.sm)
    : spacing.xl;
  return (
    <View
      style={{flex: 1}}
      onLayout={event => setHeight(event.nativeEvent.layout.height)}
    >
      <ReaderFrame
        key={doc.revision}
        html={reader.html}
        send={reader.send}
        receive={reader.receive}
      />
      {showSelectionBar ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: Math.max(spacing.xs, selectionTop),
            left: 0,
            right: 0,
            alignItems: 'center',
            zIndex: 2,
          }}
        >
          <ReadingBar reader={reader} ask={ask} compact={false} />
        </View>
      ) : null}
    </View>
  );
}
