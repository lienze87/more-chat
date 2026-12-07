import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from './AppText';
import {Button} from './Button';

export interface EmptyStateProps {
  title: string;
  description?: string;
  artwork?: React.ReactNode;
  action?: {label: string; onPress: () => void};
  fill?: boolean;
}

/** 空状态：会话列表、文件页与预览共用。 */
export function EmptyState({
  title,
  description,
  artwork,
  action,
  fill = false,
}: EmptyStateProps) {
  const {spacing} = useTheme();
  return (
    <View
      style={[
        styles.container,
        {paddingVertical: spacing.huge, gap: spacing.md},
        fill ? styles.fill : null,
      ]}
    >
      {artwork}
      <AppText variant="title" align="center">
        {title}
      </AppText>
      {description ? (
        <AppText
          variant="body"
          tone="secondary"
          align="center"
          style={styles.description}
        >
          {description}
        </AppText>
      ) : null}
      {action ? (
        <View style={{marginTop: spacing.md}}>
          <Button
            label={action.label}
            onPress={action.onPress}
            variant="soft"
            size="sm"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  fill: {flex: 1},
  description: {maxWidth: 320},
});
