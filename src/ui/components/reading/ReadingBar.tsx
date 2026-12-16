import React from 'react';
import {Pressable, View} from 'react-native';
import {excerpt} from '../../../features/reading/context';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {IconButton} from '../../primitives/IconButton';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';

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
