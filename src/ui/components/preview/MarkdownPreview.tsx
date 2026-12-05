import React from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {PREVIEW_CONTENT_BOTTOM_SPACE} from './PreviewModeToggle';
import {MarkdownText} from '../MarkdownText';
import {useTheme} from '../../theme/ThemeProvider';

export interface MarkdownPreviewProps {
  content: string;
  onOpenPath?: (path: string) => void;
}

export function MarkdownPreview({content, onOpenPath}: MarkdownPreviewProps) {
  const {colors, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={{
        paddingBottom: bottom + PREVIEW_CONTENT_BOTTOM_SPACE,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={{
          backgroundColor: colors.surface,
          padding: spacing.md,
        }}
      >
        <MarkdownText content={content} onOpenPath={onOpenPath} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
