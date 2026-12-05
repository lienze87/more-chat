import {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {motion} from '../theme/tokens';

/**
 * 按压反馈：按下时轻微缩小，松开回弹。
 *
 * 缩放比降低透明度更像「按下去」，也不会让按钮整体变灰。
 */
export function usePressScale(scale: number) {
  const value = useSharedValue(1);

  const onPressIn = () => {
    value.value = withTiming(scale, {
      duration: motion.duration.quick,
      easing: motion.easeOut,
    });
  };

  const onPressOut = () => {
    value.value = withTiming(1, {
      duration: motion.duration.quick,
      easing: motion.easeOut,
    });
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{scale: value.value}],
  }));

  return {animatedStyle, onPressIn, onPressOut};
}
