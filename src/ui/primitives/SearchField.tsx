import React, {useRef, useState} from 'react';
import {Keyboard, StyleSheet, TextInput, View} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {Icon} from './Icon';
import {IconButton} from './IconButton';
import {webInputOutline} from './interaction';

interface SearchFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  onClear?: () => void;
  placeholder: string;
  testID: string;
  clearTestID?: string;
  autoFocus?: boolean;
}

export function SearchField({
  value,
  onChangeText,
  onClear,
  placeholder,
  testID,
  clearTestID,
  autoFocus,
}: SearchFieldProps) {
  const {colors, controlSize, spacing, radius, typography} = useTheme();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingLeft: spacing.md,
        borderRadius: radius.md,
        backgroundColor: focused ? colors.fieldFocused : colors.field,
        borderColor: focused ? colors.accent : colors.border,
        borderWidth: StyleSheet.hairlineWidth,
      }}
    >
      <Icon name="search" tone={focused ? 'accent' : 'secondary'} />
      <TextInput
        ref={input}
        testID={testID}
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        returnKeyType="search"
        onSubmitEditing={() => Keyboard.dismiss()}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          typography.body,
          {
            flex: 1,
            minWidth: 0,
            minHeight: controlSize.touch,
            paddingVertical: spacing.sm,
            color: colors.text,
          },
          webInputOutline,
        ]}
      />
      {value ? (
        <IconButton
          name="close"
          size="sm"
          accessibilityLabel="清除搜索"
          testID={clearTestID ?? testID + '-clear'}
          onPress={() => {
            if (onClear) onClear();
            else onChangeText('');
            input.current?.focus();
          }}
        />
      ) : null}
    </View>
  );
}
