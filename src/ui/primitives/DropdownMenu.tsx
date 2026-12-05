import React, {useRef} from 'react';
import {Platform, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  Content,
  Item,
  ItemIndicator,
  Overlay,
  Portal,
  RadioGroup,
  RadioItem,
  Root,
  Trigger,
} from '@rn-primitives/dropdown-menu';
import {useTheme} from '../theme/ThemeProvider';
import {layout} from '../theme/tokens';
import {AppText} from './AppText';
import {Divider} from './Divider';
import {Icon, type IconName} from './Icon';
import {webPointer} from './interaction';
import {ListRow} from './ListRow';

interface DropdownAction {
  label: string;
  icon: IconName;
  onSelect: () => void;
  opensDialog?: boolean;
}

interface DropdownMenuProps {
  label: string;
  description?: string;
  /** 设置行的当前值，显示在标签右侧。 */
  value?: string;
  /** 工具栏入口只显示图标。省略图标时使用设置行。 */
  triggerIcon?: IconName;
  disabled?: boolean;
  actions: readonly DropdownAction[];
  selection?: {
    value: string;
    options: readonly {label: string; value: string}[];
    onChange: (value: string) => void;
  };
}

export function DropdownMenu({
  label,
  description,
  value,
  triggerIcon,
  disabled = false,
  actions,
  selection,
}: DropdownMenuProps) {
  const {colors, radius, spacing, iconSize, controlSize} = useTheme();
  const safeArea = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const afterClose = useRef<DropdownAction['onSelect']>(null);
  const webFocusProps =
    Platform.OS === 'web'
      ? {
          onCloseAutoFocus: () => {
            const select = afterClose.current;
            afterClose.current = null;
            if (select) {
              // 等菜单还原触发器焦点，再由新对话框接管。
              requestAnimationFrame(select);
            }
          },
        }
      : undefined;
  const insets = {
    top: safeArea.top + spacing.sm,
    bottom: safeArea.bottom + spacing.sm,
    left: safeArea.left + spacing.sm,
    right: safeArea.right + spacing.sm,
  };
  const itemStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    ...webPointer,
    minHeight: controlSize.touch,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderRadius: radius.sm,
  } as const;
  const rowStyle =
    Platform.OS === 'web'
      ? itemStyle
      : ({pressed}: {pressed: boolean}) => [
          itemStyle,
          {backgroundColor: pressed ? colors.surfaceMuted : undefined},
        ];
  const triggerStyle = {
    ...webPointer,
    borderRadius: radius.md,
    opacity: disabled ? 0.45 : 1,
    ...(triggerIcon
      ? {
          width: controlSize.touch,
          height: controlSize.touch,
          alignItems: 'center' as const,
          justifyContent: 'center' as const,
        }
      : {}),
  };
  const content = (
    <Content
      asChild
      {...webFocusProps}
      align={triggerIcon ? 'end' : 'start'}
      sideOffset={spacing.xs}
      insets={insets}
      style={{
        width: Math.min(layout.menuWidth, width - insets.left - insets.right),
        borderRadius: radius.md,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.borderStrong,
        backgroundColor: colors.surface,
        padding: spacing.xs,
      }}
    >
      <View>
        {selection ? (
          <>
            <RadioGroup
              value={selection.value}
              onValueChange={selection.onChange}
            >
              {selection.options.map(option => (
                <RadioItem
                  key={option.value}
                  value={option.value}
                  textValue={option.label}
                  accessibilityLabel={option.label}
                  style={rowStyle}
                >
                  <AppText style={styles.itemLabel}>{option.label}</AppText>
                  <ItemIndicator>
                    <Icon name="checkmark" size={iconSize.sm} tone="accent" />
                  </ItemIndicator>
                </RadioItem>
              ))}
            </RadioGroup>
            <Divider />
          </>
        ) : null}
        {actions.map(action => (
          <Item
            key={action.label}
            textValue={action.label}
            accessibilityLabel={action.label}
            style={rowStyle}
            onPress={() => {
              if (Platform.OS === 'web' && action.opensDialog) {
                afterClose.current = action.onSelect;
                return;
              }
              action.onSelect();
            }}
          >
            <Icon name={action.icon} size={iconSize.sm} />
            <AppText style={styles.itemLabel}>{action.label}</AppText>
          </Item>
        ))}
      </View>
    </Content>
  );

  return (
    <Root>
      <Trigger
        accessibilityLabel={label}
        accessibilityHint={description}
        disabled={disabled}
        accessibilityRole="button"
        style={
          Platform.OS === 'web'
            ? triggerStyle
            : ({pressed}) => [
                triggerStyle,
                {backgroundColor: pressed ? colors.surfaceMuted : undefined},
              ]
        }
      >
        {triggerIcon ? (
          <Icon name={triggerIcon} size={iconSize.md} tone="accent" />
        ) : (
          <ListRow
            label={label}
            description={description}
            value={value}
            right={
              <Icon name="chevronDown" size={iconSize.sm} tone="tertiary" />
            }
          />
        )}
      </Trigger>
      <Portal>
        {Platform.OS === 'web' ? (
          content
        ) : (
          <Overlay style={StyleSheet.absoluteFill}>{content}</Overlay>
        )}
      </Portal>
    </Root>
  );
}

const styles = StyleSheet.create({
  itemLabel: {
    flex: 1,
  },
});
