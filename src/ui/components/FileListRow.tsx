import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {BrowserEntry} from '../../features/files/workspaceBrowser';
import type {PreviewKind} from '../../features/files/fileKinds';
import {formatFileSize, formatModifiedTime} from '../../utils/fileMeta';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Icon, type IconName} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {webPointer} from '../primitives/interaction';

const KIND_LABELS: Record<PreviewKind, string> = {
  image: '图片',
  markdown: 'Markdown',
  html: 'HTML',
  json: 'JSON',
  yaml: 'YAML',
  text: '文本',
};

function presentationOf(entry: BrowserEntry): {
  icon: IconName;
  label: string;
} {
  if (entry.type === 'directory') {
    return {icon: 'folder', label: '文件夹'};
  }
  switch (entry.kind) {
    case 'image':
      return {icon: 'image', label: KIND_LABELS.image};
    case 'html':
      return {icon: 'globe', label: KIND_LABELS.html};
    case 'markdown':
    case 'json':
    case 'yaml':
      return {
        icon: 'document',
        label: KIND_LABELS[entry.kind],
      };
    case 'text':
    default:
      return {icon: 'document', label: KIND_LABELS.text};
  }
}

export interface FileListRowProps {
  entry: BrowserEntry;
  disabled?: boolean;
  onPress: () => void;
  onMore: () => void;
}

export function FileListRow({
  entry,
  disabled = false,
  onPress,
  onMore,
}: FileListRowProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const {icon, label} = presentationOf(entry);
  const meta = [
    label,
    entry.kind === 'html' ? '脚本' : undefined,
    formatFileSize(entry.size),
    formatModifiedTime(entry.mtime),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View
      style={[
        styles.row,
        {backgroundColor: colors.surface, paddingRight: spacing.xs},
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${entry.type === 'directory' ? '文件夹' : '文件'} ${entry.name}`}
        accessibilityState={{disabled}}
        disabled={disabled}
        onPress={onPress}
        style={({pressed}) => [
          styles.main,
          webPointer,
          {
            gap: spacing.md,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        <Icon
          name={icon}
          size={theme.iconSize.xl}
          tone={entry.type === 'directory' ? 'accent' : 'secondary'}
        />
        <View style={[styles.textColumn, {gap: spacing.xxs}]}>
          <AppText numberOfLines={1} ellipsizeMode="middle">
            {entry.name}
          </AppText>
          <AppText variant="footnote" tone="tertiary" numberOfLines={1}>
            {meta}
          </AppText>
        </View>
      </Pressable>
      <IconButton
        name="more"
        size="sm"
        accessibilityLabel={`${entry.name} 的操作`}
        disabled={disabled}
        onPress={onMore}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  textColumn: {
    flex: 1,
  },
});
