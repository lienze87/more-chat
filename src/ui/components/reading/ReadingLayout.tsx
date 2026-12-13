import React, {useEffect, useMemo, useState} from 'react';
import {
  Keyboard,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {READING} from '../../../config/appConfig';
import {stripMarkdown} from '../../../utils/text';
import {AppText} from '../../primitives/AppText';
import {motion} from '../../theme/tokens';
import type {useReader} from '../../hooks/useReader';
import {ReaderNavigation} from './ReaderNavigation';
import {ContentColumn} from '../../primitives/Screen';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {ReaderFrame} from './ReaderFrame';
import {ReadingBar, ReadingExcerpt} from './ReadingBar';

interface Props {
  reader: ReturnType<typeof useReader>;
  ask: (question: string) => void;
  focusInput: () => void;
  keyboardVisible: boolean;
  lastMessage?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export function ReadingLayout({
  reader,
  ask,
  focusInput,
  keyboardVisible,
  lastMessage,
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
  const [toolbarHeight, setToolbarHeight] = useState(0);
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
  const gap = closed && !compact ? spacing.xxl : spacing.lg;
  const handleDepth = compact ? controlSize.touch - gap : grip;
  const sheetHeight = useSharedValue(height);
  useEffect(() => {
    sheetHeight.value =
      dragHeight ??
      (overlay
        ? withTiming(restHeight, {
            duration: motion.duration.enter,
            easing: motion.easeOut,
          })
        : height);
  }, [dragHeight, overlay, height, restHeight, sheetHeight]);
  const sheetStyle = useAnimatedStyle(() => ({height: sheetHeight.value}));
  const toolbarStyle = useAnimatedStyle(() => ({
    bottom: sheetHeight.value + gap,
  }));
  const handleStyle = useAnimatedStyle(() => ({
    bottom: sheetHeight.value - handleDepth,
  }));
  const covered =
    overlay && height
      ? Math.min(1, (restHeight + gap + toolbarHeight) / height)
      : 0;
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
          style={split ? {flex: 1} : StyleSheet.absoluteFill}
        >
          {split ? <ReaderNavigation reader={reader} /> : null}
          <ReaderFrame
            key={doc.revision}
            html={reader.html}
            send={reader.send}
            receive={reader.receive}
          />
        </View>
      ) : null}
      {overlay ? (
        <Animated.View
          onLayout={event => setToolbarHeight(event.nativeEvent.layout.height)}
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
          <ReadingBar
            key={doc.revision}
            reader={reader}
            ask={ask}
            compact={keyboardVisible}
          />
        </Animated.View>
      ) : null}
      <Animated.View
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
          <View
            testID="reader-preview"
            style={{
              flex: 1,
              marginBottom: footerHeight,
              minHeight: 0,
              overflow: 'hidden',
              justifyContent: 'center',
              paddingHorizontal: spacing.lg,
            }}
          >
            <AppText variant="label" tone="secondary" numberOfLines={1}>
              {lastMessage
                ? stripMarkdown(lastMessage)
                : '选中原文后，可以针对段落提问'}
            </AppText>
          </View>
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
              {wide ? (
                <ReadingBar
                  key={doc.revision}
                  reader={reader}
                  ask={ask}
                  compact={keyboardVisible}
                />
              ) : null}
              <ReadingExcerpt
                reader={reader}
                focusInput={focusInput}
                compact={keyboardVisible}
              />
            </ContentColumn>
          ) : null}
          {footer}
        </View>
      </Animated.View>
      {overlay ? (
        <Animated.View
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
        </Animated.View>
      ) : null}
    </View>
  );
}
