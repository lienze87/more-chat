import React, {useState, type ReactNode} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {ClientToolCall} from '../../domain/chat/types';
import {AppText} from '../primitives/AppText';
import {Card} from '../primitives/Card';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';
import {useTheme} from '../theme/ThemeProvider';
import {presentWebToolProcess} from './webToolPresentation';

/**
 * 过程折叠面板：把一段连续的思考 / 工具步骤收进同一个弱底色容器。
 *
 * 展开后的步骤用分割线分隔（步骤自身用 `flush` 去掉卡片样式），避免一屏里
 * 叠出多个圆角卡片。
 */
export function ToolProcessDisclosure({
  calls,
  children,
}: {
  calls: ClientToolCall[];
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const {spacing, controlSize, iconSize} = useTheme();
  const label = presentWebToolProcess(calls);

  return (
    <Card
      variant="muted"
      padding="none"
      testID="web-process"
      style={styles.container}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{expanded}}
        onPress={() => setExpanded(value => !value)}
        style={({pressed}) => [
          styles.row,
          webPointer,
          {
            gap: spacing.sm,
            minHeight: controlSize.touch,
            paddingHorizontal: spacing.md,
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Icon name="globe" size={iconSize.sm} tone="secondary" />
        <AppText variant="label" tone="secondary" style={styles.label}>
          {label}
        </AppText>
        <Icon
          name={expanded ? 'chevronUp' : 'chevronDown'}
          size={iconSize.sm}
          tone="tertiary"
        />
      </Pressable>
      {expanded ? <View>{children}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 10,
  },
  row: {flexDirection: 'row', alignItems: 'center'},
  label: {flex: 1},
});
