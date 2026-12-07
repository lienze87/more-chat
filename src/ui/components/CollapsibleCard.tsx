import React, {useState, type ReactNode} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Card} from '../primitives/Card';
import {DisclosureChevron, Reveal} from '../primitives/Disclosure';
import {Icon, type IconName} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';

interface CollapsibleCardProps {
  icon: IconName;
  label: string;
  children: ReactNode;
  testID?: string;
  flush?: boolean;
}

/** 思考过程与工具过程共用的折叠容器。 */
export function CollapsibleCard({
  icon,
  label,
  children,
  testID,
  flush = false,
}: CollapsibleCardProps) {
  const theme = useTheme();
  const {spacing} = theme;
  const [expanded, setExpanded] = useState(false);

  const body = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{expanded}}
        onPress={() => setExpanded(value => !value)}
        style={({pressed}) => [
          styles.header,
          webPointer,
          {
            gap: spacing.sm,
            minHeight: theme.controlSize.touch,
            paddingHorizontal: spacing.md,
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Icon name={icon} size={theme.iconSize.sm} tone="secondary" />
        <AppText variant="label" tone="secondary" style={styles.label}>
          {label}
        </AppText>
        <DisclosureChevron expanded={expanded} />
      </Pressable>
      {expanded ? <Reveal>{children}</Reveal> : null}
    </>
  );

  if (flush) return <View testID={testID}>{body}</View>;
  return (
    <Card variant="muted" padding="none" testID={testID} style={styles.card}>
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {marginBottom: 10},
  header: {flexDirection: 'row', alignItems: 'center'},
  label: {flex: 1},
});
