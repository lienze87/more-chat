import React, {useEffect} from 'react';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {useTheme} from '../theme/ThemeProvider';
import {motion} from '../theme/tokens';
import {Icon} from './Icon';

/** 展开内容的进入动画：淡入，避免内容硬切出现。 */
export function Reveal({children}: {children: React.ReactNode}) {
  return (
    <Animated.View
      entering={FadeIn.duration(motion.duration.enter).easing(motion.easeOut)}
    >
      {children}
    </Animated.View>
  );
}

/** 展开指示箭头：展开时旋转半圈，避免直接替换图标产生的跳变。 */
export function DisclosureChevron({expanded}: {expanded: boolean}) {
  const theme = useTheme();
  const rotation = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    rotation.value = withTiming(expanded ? 1 : 0, {
      duration: motion.duration.quick,
      easing: motion.easeOut,
    });
  }, [expanded, rotation]);

  const style = useAnimatedStyle(() => ({
    transform: [{rotate: `${rotation.value * 180}deg`}],
  }));

  return (
    <Animated.View style={style}>
      <Icon name="chevronDown" size={theme.iconSize.sm} tone="tertiary" />
    </Animated.View>
  );
}
