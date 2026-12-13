import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {PreviewKind} from '../../../features/files/fileKinds';
import type {BrowserEntry} from '../../../features/files/workspaceBrowser';
import {formatFileSize, formatModifiedTime} from '../../../utils/fileMeta';
import {AppText} from '../../primitives/AppText';
import {Icon, type IconName} from '../../primitives/Icon';
import {IconButton} from '../../primitives/IconButton';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {directoryLabel, ROOTS} from './roots';

const KIND_LABELS: Record<PreviewKind, string> = {
  image: '图片',
  markdown: 'Markdown',
  html: 'HTML',
  json: 'JSON',
  yaml: 'YAML',
  text: '文本',
};

const KIND_ICONS: Record<PreviewKind, IconName> = {
  image: 'image',
  markdown: 'document',
  html: 'globe',
  json: 'document',
  yaml: 'document',
  text: 'document',
};

export function FileRow({
  entry,
  disabled,
  onPress,
  onMore,
}: {
  entry: BrowserEntry;
  disabled: boolean;
  onPress: () => void;
  onMore: () => void;
}) {
  const {colors, spacing, iconSize, controlSize} = useTheme();
  const root = ROOTS[entry.path];
  const directory = entry.type === 'directory';
  const kind = entry.kind ?? 'text';
  const label = root ? directoryLabel(entry.path) : entry.name;
  const description = root
    ? root.library
      ? '已缓存的 arXiv 论文'
      : entry.name + '/'
    : [
        directory ? '文件夹' : KIND_LABELS[kind],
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
        accessibilityLabel={`${directory ? '文件夹' : '文件'} ${entry.name}`}
        accessibilityState={{disabled}}
        testID={root?.testID}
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
            minHeight: controlSize.touch,
          },
        ]}
      >
        <Icon
          name={root?.icon ?? (directory ? 'folder' : KIND_ICONS[kind])}
          size={iconSize.lg}
          tone={directory ? 'accent' : 'secondary'}
        />
        <View style={{flex: 1, gap: spacing.xxs}}>
          <AppText numberOfLines={1} ellipsizeMode="middle">
            {label}
          </AppText>
          <AppText variant="footnote" tone="tertiary" numberOfLines={1}>
            {description}
          </AppText>
        </View>
      </Pressable>
      {root?.library ? null : (
        <IconButton
          name="more"
          size="sm"
          accessibilityLabel={`${entry.name} 的操作`}
          disabled={disabled}
          onPress={onMore}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  main: {flex: 1, flexDirection: 'row', alignItems: 'center'},
});
