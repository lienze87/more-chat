import React from 'react';
import {Modal, StyleSheet} from 'react-native';
import Animated, {SlideInRight} from 'react-native-reanimated';
import {motion} from '../theme/tokens';

interface SidePageProps {
  onClose: () => void;
  /** Android 返回键；默认关闭页面，需要先关闭内部弹窗时由调用方覆盖。 */
  onRequestClose?: () => void;
  children: React.ReactNode;
}

/**
 * 从右侧滑入的整页容器。
 *
 * 阅读器的标注、目录和修改确认共用这个页面，替代从下向上的 Modal 动画。
 */
export function SidePage({
  onClose,
  onRequestClose = onClose,
  children,
}: SidePageProps) {
  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={onRequestClose}
    >
      <Animated.View
        style={styles.page}
        entering={SlideInRight.duration(motion.duration.enter).easing(
          motion.easeOut,
        )}
      >
        {children}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: {flex: 1},
});
