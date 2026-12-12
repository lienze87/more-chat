import React, {useMemo, useState} from 'react';
import {
  Keyboard,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {IconButton} from '../../primitives/IconButton';
import {ContentColumn} from '../../primitives/Screen';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {ReaderFrame} from './ReaderFrame';
import {ReadingBar} from './ReadingBar';

interface Props {
  reader: ReturnType<typeof useReader>;
  ask: (question: string) => void;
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
  const [restHeight, setRestHeight] = useState(0);
  const [dragHeight, setDragHeight] = useState<number>();
  const dragging = doc && !wide && dragHeight !== undefined;
  const closed = doc && !wide && panel === 'closed' && !dragging;
  const full = doc && !wide && panel === 'full' && !dragging;
  const minimum = footerHeight + controlSize.touch + spacing.md;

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
        // iOS WebView 归零后会丢失滚动位置，全屏时保留半屏视口。
        <View
          pointerEvents={full ? 'none' : 'auto'}
          accessibilityElementsHidden={!!full}
          importantForAccessibility={full ? 'no-hide-descendants' : 'auto'}
          style={
            full
              ? {position: 'absolute', width: '100%', height: '50%', opacity: 0}
              : {flex: 1, minHeight: split ? 0 : spacing.xs}
          }
        >
          <ReaderFrame
            key={doc.revision}
            html={reader.html}
            send={reader.send}
            receive={reader.receive}
          />
        </View>
      ) : null}
      <View
        onLayout={event => {
          if (!dragging) setRestHeight(event.nativeEvent.layout.height);
        }}
        style={[
          dragging ? {height: dragHeight} : closed ? undefined : {flex: 1},
          doc && {
            minHeight: split ? 0 : minimum,
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderTopWidth: split ? 0 : StyleSheet.hairlineWidth,
            borderLeftWidth: split ? StyleSheet.hairlineWidth : 0,
          },
        ]}
      >
        {doc ? (
          <View
            testID="reader-panel-handle"
            {...drag.panHandlers}
            style={{paddingHorizontal: spacing.sm}}
          >
            {!wide ? (
              <View
                style={{
                  alignSelf: 'center',
                  width: controlSize.compactCircle,
                  height: spacing.xs,
                  backgroundColor: colors.borderStrong,
                  borderRadius: radius.pill,
                  marginTop: spacing.sm,
                }}
              />
            ) : null}
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
              <Pressable
                disabled={wide}
                accessibilityRole={wide ? 'header' : 'button'}
                accessibilityLabel={
                  wide ? '阅读对话' : closed ? '展开阅读对话' : '收起阅读对话'
                }
                onPress={() => {
                  if (!closed) Keyboard.dismiss();
                  setPanel(closed ? 'half' : 'closed');
                }}
                style={[
                  {
                    flex: 1,
                    minHeight: controlSize.touch,
                    justifyContent: 'center',
                    paddingHorizontal: spacing.sm,
                  },
                  !wide && webPointer,
                ]}
              >
                <AppText variant="label" tone="secondary">
                  阅读对话
                </AppText>
              </Pressable>
              {!wide && panel !== 'closed' ? (
                <IconButton
                  name={panel === 'full' ? 'contract' : 'chevronDown'}
                  accessibilityLabel={
                    panel === 'full' ? '恢复半屏' : '收起对话'
                  }
                  testID="reader-collapse"
                  onPress={() => {
                    Keyboard.dismiss();
                    setPanel(panel === 'full' ? 'half' : 'closed');
                  }}
                />
              ) : null}
              {!wide && panel !== 'full' ? (
                <IconButton
                  name={panel === 'closed' ? 'chevronUp' : 'expand'}
                  accessibilityLabel={
                    panel === 'closed' ? '展开对话' : '全屏对话'
                  }
                  testID="reader-expand"
                  onPress={() => setPanel(panel === 'closed' ? 'half' : 'full')}
                />
              ) : null}
            </View>
          </View>
        ) : null}
        <View
          style={
            closed
              ? {display: 'none'}
              : {flex: 1, minHeight: 0, overflow: 'hidden'}
          }
        >
          {children}
        </View>
        <View
          onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}
        >
          {doc ? (
            <ContentColumn>
              <ReadingBar
                key={doc.revision}
                reader={reader}
                ask={ask}
                focusInput={focusInput}
                compact={keyboardVisible}
              />
            </ContentColumn>
          ) : null}
          {footer}
        </View>
      </View>
    </View>
  );
}
