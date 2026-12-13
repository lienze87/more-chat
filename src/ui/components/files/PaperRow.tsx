import React from 'react';
import {View} from 'react-native';
import type {PaperBrowserEntry} from '../../../features/files/libraryBrowser';
import {formatFileSize} from '../../../utils/fileMeta';
import {Icon} from '../../primitives/Icon';
import {ListRow} from '../../primitives/ListRow';
import {useTheme} from '../../theme/ThemeProvider';

export function PaperRow({
  entry,
  disabled,
  onPress,
}: {
  entry: PaperBrowserEntry;
  disabled: boolean;
  onPress: () => void;
}) {
  const {colors, iconSize} = useTheme();
  const {paper: item} = entry;
  return (
    <View style={{backgroundColor: colors.surface}}>
      <ListRow
        label={item.title}
        testID={'paper-' + item.id}
        description={[
          'arXiv ' + item.id + ' · ' + formatFileSize(item.bytes),
          item.section ? '上次读到 ' + item.section : undefined,
        ]
          .filter(Boolean)
          .join('\n')}
        right={<Icon name="chevronRight" size={iconSize.sm} tone="tertiary" />}
        accessibilityState={{disabled}}
        onPress={onPress}
      />
    </View>
  );
}
