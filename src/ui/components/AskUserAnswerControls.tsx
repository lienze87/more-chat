import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import type {AskUserOption} from '../../features/extensions/askUser';
import {AppText} from '../primitives/AppText';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';
import {useTheme} from '../theme/ThemeProvider';

/** 选中标记：choice 用圆形单选，score 与 boolean 只靠底色区分。 */
function Indicator({selected, multi}: {selected: boolean; multi: boolean}) {
  const {colors} = useTheme();
  return (
    <View
      style={[
        styles.indicator,
        {
          borderColor: selected ? colors.accent : colors.borderStrong,
          borderRadius: multi ? 4 : 10,
          backgroundColor: selected ? colors.accent : 'transparent',
        },
      ]}
    >
      {selected ? (
        <Icon
          name="checkmark"
          size={12}
          color={colors.onAccent}
          style={styles.indicatorIcon}
        />
      ) : null}
    </View>
  );
}

interface ChoiceOptionsProps {
  options: AskUserOption[];
  multiSelect: boolean;
  selected: string[];
  disabled: boolean;
  onChange: (label: string) => void;
}

/** choice：选项列表，单选或多选。 */
export function ChoiceOptions({
  options,
  multiSelect,
  selected,
  disabled,
  onChange,
}: ChoiceOptionsProps) {
  const theme = useTheme();
  const {colors, spacing, radius} = theme;

  return (
    <View style={{gap: spacing.xs}}>
      {options.map(option => {
        const active = selected.includes(option.label);
        return (
          <Pressable
            key={option.label}
            accessibilityRole={multiSelect ? 'checkbox' : 'radio'}
            accessibilityLabel={
              option.description
                ? `${option.label}，${option.description}`
                : option.label
            }
            accessibilityState={{checked: active, disabled}}
            disabled={disabled}
            onPress={() => onChange(option.label)}
            style={({pressed}) => [
              styles.row,
              webPointer,
              {
                borderColor: active ? colors.accent : colors.borderStrong,
                borderRadius: radius.md,
                backgroundColor: active ? colors.accentSoft : colors.surface,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                minHeight: theme.controlSize.touch,
                gap: spacing.sm,
                opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Indicator selected={active} multi={multiSelect} />
            <View style={styles.textColumn}>
              <AppText variant="label">{option.label}</AppText>
              {option.description ? (
                <AppText variant="caption" tone="tertiary">
                  {option.description}
                </AppText>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

interface ScoreScaleProps {
  min: number;
  max: number;
  lowLabel?: string;
  highLabel?: string;
  value?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

/** score：等距档位，两端可标注含义。 */
export function ScoreScale({
  min,
  max,
  lowLabel,
  highLabel,
  value,
  disabled,
  onChange,
}: ScoreScaleProps) {
  const theme = useTheme();
  const {colors, spacing, radius} = theme;
  const levels: number[] = [];
  for (let level = min; level <= max; level += 1) {
    levels.push(level);
  }

  return (
    <View style={{gap: spacing.xs}}>
      <View style={[styles.scale, {gap: spacing.xs}]}>
        {levels.map(level => {
          const active = value === level;
          return (
            <Pressable
              key={level}
              accessibilityRole="radio"
              accessibilityLabel={`${level}`}
              accessibilityState={{checked: active, disabled}}
              disabled={disabled}
              onPress={() => onChange(level)}
              style={({pressed}) => [
                styles.level,
                webPointer,
                {
                  borderColor: active ? colors.accent : colors.borderStrong,
                  borderRadius: radius.md,
                  backgroundColor: active ? colors.accentSoft : colors.surface,
                  minHeight: theme.controlSize.touch,
                  opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
                },
              ]}
            >
              <AppText variant="label" tone={active ? 'accent' : 'secondary'}>
                {`${level}`}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {lowLabel || highLabel ? (
        <View style={styles.anchors}>
          <AppText variant="caption" tone="tertiary">
            {lowLabel ?? ''}
          </AppText>
          <AppText variant="caption" tone="tertiary">
            {highLabel ?? ''}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

interface BooleanOptionsProps {
  yesLabel: string;
  noLabel: string;
  value?: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}

/** boolean：两个并排的判定按钮。 */
export function BooleanOptions({
  yesLabel,
  noLabel,
  value,
  disabled,
  onChange,
}: BooleanOptionsProps) {
  const theme = useTheme();
  const {colors, spacing, radius} = theme;
  const choices = [
    {label: yesLabel, decision: true},
    {label: noLabel, decision: false},
  ];

  return (
    <View style={[styles.scale, {gap: spacing.sm}]}>
      {choices.map(choice => {
        const active = value === choice.decision;
        return (
          <Pressable
            key={String(choice.decision)}
            accessibilityRole="radio"
            accessibilityLabel={choice.label}
            accessibilityState={{checked: active, disabled}}
            disabled={disabled}
            onPress={() => onChange(choice.decision)}
            style={({pressed}) => [
              styles.level,
              styles.grow,
              webPointer,
              {
                borderColor: active ? colors.accent : colors.borderStrong,
                borderRadius: radius.md,
                backgroundColor: active ? colors.accentSoft : colors.surface,
                minHeight: theme.controlSize.touch,
                paddingHorizontal: spacing.md,
                opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <AppText variant="label" tone={active ? 'accent' : 'secondary'}>
              {choice.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  indicator: {
    width: 20,
    height: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorIcon: {
    textAlign: 'center',
  },
  textColumn: {
    flex: 1,
    gap: 1,
  },
  scale: {
    flexDirection: 'row',
  },
  level: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  grow: {
    flexGrow: 1,
  },
  anchors: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
