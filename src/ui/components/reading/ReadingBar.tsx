import React, {useState} from 'react';
import {Pressable, View} from 'react-native';
import {excerpt} from '../../../features/reading/context';
import {copyText} from '../../../adapters/platform/clipboard';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {IconButton} from '../../primitives/IconButton';
import {showAlert} from '../../primitives/dialogStore';
import {showToast} from '../../primitives/toastStore';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';

export function ReadingBar({
  reader,
  ask,
  compact,
}: {
  reader: ReturnType<typeof useReader>;
  ask?: (question: string) => void;
  compact: boolean;
}) {
  const {colors, spacing, radius} = useTheme();
  const {doc, selection} = reader;
  const [busy, setBusy] = useState(false);
  if (!doc || !selection || compact) return null;
  const document = doc;
  const range = selection;
  async function copy() {
    if (busy) return;
    setBusy(true);
    try {
      await copyText(excerpt(document, range));
      showToast('已复制');
    } catch (error) {
      showAlert('复制失败', (error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      testID="reader-selection-bar"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.xs,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.pill,
        boxShadow: `0 2px ${spacing.md}px ${colors.shadow}`,
      }}
    >
      <Button
        label="复制"
        testID="reader-copy"
        size="sm"
        variant="plain"
        disabled={busy}
        onPress={() => void copy()}
      />
      <Button
        label="标注"
        testID="reader-note"
        size="sm"
        variant="plain"
        disabled={busy}
        onPress={() => reader.mark('note')}
      />
      {!reader.preview ? (
        <Button
          disabled={!ask}
          label="翻译"
          accessibilityLabel={
            ask ? '发送请求：翻译选文' : '翻译暂不可用，正在处理请求'
          }
          variant="plain"
          size="sm"
          testID="reader-翻译"
          onPress={() => ask?.('翻译这段选文。')}
        />
      ) : null}
    </View>
  );
}

export function ReadingExcerpt({
  reader,
  focusInput,
  compact,
}: {
  reader: ReturnType<typeof useReader>;
  focusInput: () => void;
  compact: boolean;
}) {
  const {colors, spacing, radius, controlSize} = useTheme();
  const {doc, selection, markColor} = reader;
  if (!doc || !selection) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.sm,
        marginHorizontal: spacing.lg,
        backgroundColor: colors.surfaceMuted,
        borderRadius: radius.md,
        borderLeftWidth: spacing.xs,
        borderLeftColor: colors.marks[markColor],
      }}
    >
      <Pressable
        testID="reader-提问"
        accessibilityRole="button"
        accessibilityLabel="针对选文提问"
        onPress={() => {
          if (reader.panel === 'closed') reader.setPanel('half');
          focusInput();
        }}
        style={[
          webPointer,
          {flex: 1, minHeight: controlSize.touch, justifyContent: 'center'},
        ]}
      >
        {!compact ? (
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            {doc.blocks[selection.first].section || doc.title}
          </AppText>
        ) : null}
        <AppText variant="label" numberOfLines={1}>
          {excerpt(doc, selection)}
        </AppText>
      </Pressable>
      <IconButton
        name="close"
        accessibilityLabel="移除选文"
        onPress={reader.clear}
      />
    </View>
  );
}
