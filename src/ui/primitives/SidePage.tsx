import React from 'react';
import {Modal, StyleSheet} from 'react-native';
import Animated, {SlideInRight} from 'react-native-reanimated';
import {motion} from '../theme/tokens';

interface SidePageProps {
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * 从右侧滑入的整页容器。
 *
 * 阅读器的标注、目录和修改确认共用这个页面，替代从下向上的 Modal 动画。
 */
export function SidePage({onClose, children}: SidePageProps) {
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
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
