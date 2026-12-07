import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';

/** 1px 分割线：所有列表 / 卡片内的分隔统一走这里。 */
export function Divider({inset = 0}: {inset?: number}) {
  const {colors} = useTheme();
  return (
    <View
      style={[styles.line, {backgroundColor: colors.border, marginLeft: inset}]}
    />
  );
}

const styles = StyleSheet.create({line: {height: StyleSheet.hairlineWidth}});
