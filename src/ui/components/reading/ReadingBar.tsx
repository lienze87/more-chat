import React from 'react';
import {
  StyleSheet,
  Keyboard,
  PanResponder,
  View,
  ScrollView,
} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {IconButton} from '../../primitives/IconButton';
import {useTheme} from '../../theme/ThemeProvider';
import {excerpt} from '../../../features/reading/context';

export function ReadingBar({
  reader,
  ask,
}: {
  reader: ReturnType<typeof useReader>;
  ask: (question: string) => void;
}) {
  const {colors, spacing} = useTheme();
  const {doc, panel, selection, wide, setPanel} = reader;
  if (!doc) return null;
  function expand() {
    setPanel(panel === 'closed' ? 'half' : 'full');
  }
  function collapse() {
    Keyboard.dismiss();
    setPanel(panel === 'full' ? 'half' : 'closed');
  }
  const drag = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 8,
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 0) collapse();
      else expand();
    },
  });
  const row = {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  } as const;
  return (
    <View
      style={{
        borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
      }}
    >
      <View style={row} {...drag.panHandlers}>
        {!wide && panel !== 'closed' ? (
          <IconButton
            name="chevronDown"
            accessibilityLabel="收起对话"
            testID="reader-collapse"
            onPress={collapse}
          />
        ) : null}
        <AppText
          variant="label"
          tone="secondary"
          style={{flex: 1, marginHorizontal: spacing.sm}}
          numberOfLines={1}
        >
          {selection ? excerpt(doc, selection) : '阅读对话'}
        </AppText>
        {selection ? (
          <IconButton
            name="close"
            accessibilityLabel="移除选文"
            onPress={reader.clear}
          />
        ) : null}
        {!wide && panel !== 'full' ? (
          <IconButton
            name="chevronUp"
            accessibilityLabel={panel === 'closed' ? '展开对话' : '全屏对话'}
            testID="reader-expand"
            onPress={expand}
          />
        ) : null}
      </View>
      {selection ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={row}
        >
          <Button
            label="高亮"
            testID="reader-highlight"
            size="sm"
            variant="plain"
            onPress={() => reader.mark('highlight')}
          />
          <Button
            label="批注"
            testID="reader-note"
            size="sm"
            variant="plain"
            onPress={() => reader.mark('note')}
          />
          <Button
            label="书签"
            testID="reader-bookmark"
            size="sm"
            variant="plain"
            onPress={() => reader.mark('bookmark')}
          />
          <View
            style={{
              height: spacing.xl,
              width: StyleSheet.hairlineWidth,
              backgroundColor: colors.borderStrong,
              marginHorizontal: spacing.sm,
            }}
          />
          {['提问', '解释', '翻译'].map(label => (
            <Button
              key={label}
              label={label}
              accessibilityLabel={
                label === '提问'
                  ? '针对选文提问'
                  : '发送请求：' + label + '选文'
              }
              icon={label === '提问' ? undefined : 'spark'}
              variant="plain"
              size="sm"
              testID={'reader-' + label}
              onPress={() => {
                setPanel('half');
                if (label !== '提问') ask(label + '这段选文。');
              }}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
