import React from 'react';
import {View} from 'react-native';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from './AppText';
import {Reveal} from './Disclosure';

export function InlineNotice({message}: {message?: string}) {
  const {colors, spacing} = useTheme();
  if (!message) return null;
  return (
    <Reveal>
      <View
        style={{
          backgroundColor: colors.accentSoft,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.xs,
        }}
      >
        <AppText
          variant="footnote"
          tone="accent"
          accessibilityLiveRegion="polite"
        >
          {message}
        </AppText>
      </View>
    </Reveal>
  );
}
