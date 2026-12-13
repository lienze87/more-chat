import React from 'react';
import Animated, {FadeIn, FadeOut} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {View} from 'react-native';
import {motion} from '../theme/tokens';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from './AppText';
import {useToastStore} from './toastStore';

/** 轻提示出口：位于页面底部，不拦截触摸。 */
export function ToastHost() {
  const message = useToastStore(state => state.message);
  const insets = useSafeAreaInsets();
  const {colors, radius, spacing} = useTheme();
  if (!message) return null;
  return (
    <Animated.View
      pointerEvents="none"
      entering={FadeIn.duration(motion.duration.enter).easing(motion.easeOut)}
      exiting={FadeOut.duration(motion.duration.exit).easing(motion.easeOut)}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: insets.bottom + spacing.xxl,
        alignItems: 'center',
      }}
    >
      <View
        style={{
          maxWidth: '86%',
          backgroundColor: colors.text,
          borderRadius: radius.pill,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
        }}
      >
        <AppText
          variant="footnote"
          align="center"
          style={{color: colors.surface}}
        >
          {message}
        </AppText>
      </View>
    </Animated.View>
  );
}
