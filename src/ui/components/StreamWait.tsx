import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
  type SharedValue,
} from 'react-native-reanimated';
import {STREAM_DISPLAY} from '../../config/appConfig';
import {motion} from '../theme/tokens';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';

function Highlight({
  phase,
  delay,
  children,
}: {
  phase: SharedValue<number>;
  delay: number;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: 0.7 + 0.3 * Math.cos((phase.value - delay) * Math.PI * 2),
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

function Indicator() {
  const {colors, spacing, typography} = useTheme();
  const reduced = useReducedMotion();
  const phase = useSharedValue(0);
  const size = typography.footnote.fontSize * 1.5;
  useEffect(() => {
    if (!reduced)
      phase.value = withRepeat(
        withTiming(1, {
          duration: STREAM_DISPLAY.shimmerMs,
          easing: Easing.linear,
        }),
        -1,
      );
  }, [phase, reduced]);
  return (
    <Animated.View
      accessible
      accessibilityLabel="正在生成"
      testID="stream-wait"
      entering={reduced ? undefined : FadeIn.duration(motion.duration.enter)}
      exiting={reduced ? undefined : FadeOut.duration(motion.duration.exit)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      <View aria-hidden style={{width: size, height: size}}>
        {[0, 120, 240].map((angle, i) => (
          <View
            key={angle}
            style={{
              position: 'absolute',
              width: size,
              height: size,
              alignItems: 'center',
              transform: [{rotate: `${angle}deg`}],
            }}
          >
            <Highlight phase={phase} delay={reduced ? 0 : i / 3}>
              <View
                style={{
                  width: size * 0.36,
                  height: size * 0.54,
                  borderWidth: 1.3,
                  borderRadius: size,
                  borderColor: colors.text,
                }}
              />
            </Highlight>
          </View>
        ))}
      </View>
      <View aria-hidden style={{flexDirection: 'row'}}>
        {Array.from('正在生成…', (char, i) => (
          <Highlight key={i} phase={phase} delay={reduced ? 0 : i / 7}>
            <AppText variant="footnote">{char}</AppText>
          </Highlight>
        ))}
      </View>
    </Animated.View>
  );
}

export function StreamWait() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setVisible(true),
      STREAM_DISPLAY.waitDelayMs,
    );
    return () => clearTimeout(timer);
  }, []);
  return visible ? <Indicator /> : null;
}
