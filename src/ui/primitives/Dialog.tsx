import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  BackHandler,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import {Content, Portal, Root} from '@rn-primitives/dialog';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {scheduleOnRN} from 'react-native-worklets';
import {useTheme} from '../theme/ThemeProvider';
import {layout, motion} from '../theme/tokens';
import {AppText} from './AppText';
import {Button} from './Button';
import {Divider} from './Divider';
import {Icon} from './Icon';
import {TextField} from './TextField';
import {webPointer} from './interaction';
import {
  useDialogStore,
  type DialogButton,
  type DialogRequest,
} from './dialogStore';

/**
 * 对话框宿主：在 AppRoot 内挂载一次，负责渲染 `showAlert` / `openActionMenu`
 * 排队的请求。按钮数量 > 2 时自动切换为纵向操作菜单。
 *
 * 弹层容器交给 `@rn-primitives/dialog`：原生端提供 back 键、读屏模态语义
 * 与焦点恢复，Web 端由 Radix 负责焦点陷阱与 Esc。视觉、动画和队列语义仍由
 * 这里控制，避免把设计令牌交给第三方主题。
 */
export function DialogHost() {
  const theme = useTheme();
  const current = useDialogStore(state => state.current);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const progress = useSharedValue(0);
  const closingToken = useRef(0);
  // 关闭时保留最后一个请求，等滑出动画结束再卸载。
  const [rendered, setRendered] = useState(current !== null);
  const [visibleRequest, setVisibleRequest] = useState<DialogRequest | null>(
    current,
  );

  if (current && current !== visibleRequest) {
    setVisibleRequest(current);
    if (!rendered) {
      setRendered(true);
    }
  }

  // 输入框弹窗需要知道键盘高度：Android 的 edge-to-edge 窗口不再随键盘缩小。
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    const show = Keyboard.addListener('keyboardDidShow', event =>
      setKeyboardHeight(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const finishClose = useCallback((token: number) => {
    if (closingToken.current !== token) {
      return;
    }
    setRendered(false);
    setVisibleRequest(null);
  }, []);

  useEffect(() => {
    if (current) {
      // 新弹窗会让正在收尾的旧弹窗动画失效，避免它把新弹窗一起卸载掉。
      closingToken.current += 1;
      progress.value = withTiming(1, {
        duration: motion.duration.enter,
        easing: motion.easeOut,
      });
      return;
    }
    if (!rendered) {
      return;
    }
    const token = ++closingToken.current;
    progress.value = withTiming(
      0,
      {duration: motion.duration.exit, easing: motion.easeOut},
      finished => {
        if (finished) {
          scheduleOnRN(finishClose, token);
        }
      },
    );
  }, [current, finishClose, progress, rendered]);

  const backdropStyle = useAnimatedStyle(() => ({opacity: progress.value}));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{scale: 0.96 + progress.value * 0.04}],
  }));

  // Esc（Web）与返回键（Android）关闭当前弹窗。
  useEffect(() => {
    if (!rendered) {
      return;
    }
    if (Platform.OS === 'web') {
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          closeAsCancel();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        closeAsCancel();
        return true;
      },
    );
    return () => subscription.remove();
  }, [rendered]);

  if (!rendered || !visibleRequest) {
    return null;
  }

  const request = current ?? visibleRequest;

  const layers = (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.backdrop,
          {backgroundColor: theme.colors.overlay},
          backdropStyle,
        ]}
      />
      {/*
        遮罩用「外层可点 + 卡片吞掉点击」的写法：空白区自己就是点击目标，
        卡片再套一层 Pressable 吞掉误触，点卡片内不会关弹窗。
      */}
      <Pressable
        style={styles.backdrop}
        onPress={closeAsCancel}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        focusable={false}
        tabIndex={-1}
      >
        {/*
          键盘避让：Android 新版 edge-to-edge 下窗口不会随键盘缩小，这里用
          键盘事件高度给居中容器补底部内边距，把卡片整体抬到键盘上方。
        */}
        <Pressable
          style={[
            styles.flex,
            styles.center,
            styles.cardArea,
            {paddingBottom: request.prompt ? keyboardHeight : 0},
          ]}
          onPress={closeAsCancel}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Pressable
            style={styles.cardWrapper}
            onPress={() => undefined}
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Animated.View style={[styles.animatedCard, cardStyle]}>
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.colors.surface,
                    borderRadius: theme.radius.xl,
                  },
                ]}
              >
                <DialogBody
                  request={request}
                  onSelect={button => {
                    if (current) {
                      useDialogStore.getState().dismiss(current.id, button);
                    }
                  }}
                  onClose={() => {
                    if (current) {
                      useDialogStore.getState().dismiss(current.id);
                    }
                  }}
                />
              </View>
            </Animated.View>
          </Pressable>
        </Pressable>
      </Pressable>
    </>
  );

  // Web 走 Modal：抽屉等页面也用 Modal 渲染到 body，Portal 会被抽屉盖住。
  if (Platform.OS === 'web') {
    return (
      <Modal
        visible
        transparent
        animationType="none"
        onRequestClose={closeAsCancel}
        statusBarTranslucent
      >
        {/* React Native 没有 <dialog> 标签，只能用角色表达模态语义。 */}
        <View
          accessibilityRole="dialog"
          aria-modal
          aria-label={request.title}
          style={styles.surface}
        >
          {layers}
        </View>
      </Modal>
    );
  }

  return (
    <Root
      open={rendered}
      onOpenChange={value => {
        if (!value) {
          closeAsCancel();
        }
      }}
    >
      <Portal>
        <Content accessibilityLabel={request.title} style={styles.surface}>
          {layers}
        </Content>
      </Portal>
    </Root>
  );
}

/** 取消语义：有取消按钮时走取消，输入框直接关，单按钮提示视为确认。 */
function closeAsCancel(): void {
  const {current, dismiss} = useDialogStore.getState();
  if (!current) {
    return;
  }
  const cancel = current.buttons.find(button => button.style === 'cancel');
  if (cancel) {
    dismiss(current.id, cancel);
    return;
  }
  if (current.prompt) {
    dismiss(current.id);
    return;
  }
  if (current.buttons.length === 1) {
    dismiss(current.id, current.buttons[0]);
  }
}

function DialogBody({
  request,
  onSelect,
  onClose,
}: {
  request: DialogRequest;
  onSelect: (button: DialogButton) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const {colors, spacing} = theme;

  if (request.prompt) {
    return (
      <DialogPrompt key={request.id} request={request} onClose={onClose} />
    );
  }

  const isMenu = request.buttons.length > 2;
  const actions = request.buttons.filter(button => button.style !== 'cancel');
  const cancel = request.buttons.find(button => button.style === 'cancel');
  const tone =
    request.tone ?? (hasDestructive(request.buttons) ? 'danger' : 'info');

  return (
    <View>
      <View
        style={[
          styles.body,
          {padding: spacing.xl, gap: spacing.sm},
          // 操作菜单的标题与各行动作一起居中，避免同一弹层里两套对齐。
          isMenu ? styles.menuBody : null,
        ]}
      >
        <View style={styles.titleRow}>
          {/* 只有确认类对话框需要警示图标，操作菜单保持轻量。 */}
          {tone === 'danger' && !isMenu ? (
            <Icon name="alert" size={theme.iconSize.xl} tone="danger" />
          ) : null}
          <AppText
            variant="title"
            style={[styles.title, isMenu ? styles.menuTitle : null]}
          >
            {request.title}
          </AppText>
        </View>
        {request.message ? (
          <AppText
            variant="body"
            tone="secondary"
            align={isMenu ? 'center' : undefined}
          >
            {request.message}
          </AppText>
        ) : null}
      </View>

      {isMenu ? (
        <View>
          <Divider />
          {actions.map((button, index) => (
            <View key={`${button.text}-${index}`}>
              {index > 0 ? <Divider /> : null}
              <DialogRow button={button} onPress={() => onSelect(button)} />
            </View>
          ))}
          {cancel ? (
            <View>
              <Divider />
              <View
                style={{
                  height: spacing.sm,
                  backgroundColor: colors.surfaceMuted,
                }}
              />
              <Divider />
              <DialogRow button={cancel} onPress={() => onSelect(cancel)} />
            </View>
          ) : null}
        </View>
      ) : (
        <View
          style={[
            styles.buttonRow,
            {
              paddingHorizontal: spacing.lg,
              paddingBottom: spacing.lg,
              gap: spacing.sm,
            },
          ]}
        >
          {cancel ? (
            <View style={styles.flexButton}>
              <DialogButtonView
                button={cancel}
                onPress={() => onSelect(cancel)}
                variant="ghost"
              />
            </View>
          ) : null}
          {actions.map((button, index) => (
            <View key={`${button.text}-${index}`} style={styles.flexButton}>
              <DialogButtonView
                button={button}
                onPress={() => onSelect(button)}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function DialogRow({
  button,
  onPress,
}: {
  button: DialogButton;
  onPress: () => void;
}) {
  const theme = useTheme();
  const destructive = button.style === 'destructive';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.text}
      onPress={onPress}
      style={({pressed}) => [
        styles.menuRow,
        webPointer,
        {
          backgroundColor: pressed ? theme.colors.surfaceMuted : 'transparent',
          paddingVertical: theme.spacing.lg,
        },
      ]}
    >
      <AppText
        variant="body"
        align="center"
        style={{
          color: destructive ? theme.colors.danger : theme.colors.text,
          fontWeight: destructive ? '600' : '500',
        }}
      >
        {button.text}
      </AppText>
    </Pressable>
  );
}

function DialogButtonView({
  button,
  onPress,
  variant,
}: {
  button: DialogButton;
  onPress: () => void;
  variant?: 'ghost';
}) {
  const theme = useTheme();
  const destructive = button.style === 'destructive';
  const ghost = variant === 'ghost';
  const background = ghost
    ? 'transparent'
    : destructive
      ? theme.colors.danger
      : theme.colors.accent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.text}
      onPress={onPress}
      style={({pressed}) => [
        styles.dialogButton,
        webPointer,
        {
          backgroundColor: background,
          borderColor: theme.colors.border,
          borderWidth: ghost ? StyleSheet.hairlineWidth : 0,
          borderRadius: theme.radius.md,
          minHeight: theme.controlSize.touch,
          minWidth: theme.controlSize.touch,
          paddingVertical: theme.spacing.sm,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <AppText
        variant="body"
        style={{
          color: ghost ? theme.colors.textSecondary : theme.colors.onAccent,
          fontWeight: '600',
        }}
      >
        {button.text}
      </AppText>
    </Pressable>
  );
}

function hasDestructive(buttons: DialogButton[]): boolean {
  return buttons.some(button => button.style === 'destructive');
}

/** 单行文本输入弹窗：复用对话框队列与卡片样式。 */
function DialogPrompt({
  request,
  onClose,
}: {
  request: DialogRequest;
  onClose: () => void;
}) {
  const theme = useTheme();
  const {spacing} = theme;
  const prompt = request.prompt;
  const [value, setValue] = useState(prompt?.initialValue ?? '');
  const [error, setError] = useState<string>();

  if (!prompt) {
    return null;
  }

  const submit = () => {
    const next = value.trim();
    if (!next) {
      return;
    }
    const validationError = prompt.validate?.(next);
    if (validationError) {
      setError(validationError);
      return;
    }
    prompt.onSubmit(next);
    onClose();
  };

  return (
    <View style={styles.promptKav}>
      <View style={{padding: spacing.xl, gap: spacing.md}}>
        <AppText variant="title">{request.title}</AppText>
        {request.message ? (
          <AppText variant="body" tone="secondary">
            {request.message}
          </AppText>
        ) : null}
        <TextField
          label={prompt.label ?? '内容'}
          value={value}
          onChangeText={next => {
            setValue(next);
            setError(undefined);
          }}
          placeholder={prompt.placeholder}
          maxLength={prompt.maxLength}
          autoFocus
          onSubmitEditing={submit}
        />
        {error ? (
          <AppText
            variant="footnote"
            tone="danger"
            accessibilityLiveRegion="polite"
          >
            {error}
          </AppText>
        ) : null}
        <View style={[styles.buttonRow, {gap: spacing.sm}]}>
          <View style={styles.flexButton}>
            <Button
              label={prompt.cancelText ?? '取消'}
              variant="secondary"
              onPress={onClose}
              fullWidth
            />
          </View>
          <View style={styles.flexButton}>
            <Button
              label={prompt.submitText ?? '保存'}
              onPress={submit}
              disabled={value.trim().length === 0}
              fullWidth
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  surface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // Modal / Portal 的挂载层可能是 pointer-events: none，这里重新打开。
    pointerEvents: 'auto',
  },
  animatedCard: {
    width: '100%',
  },
  cardArea: {
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardWrapper: {
    width: '100%',
    maxWidth: layout.dialogMaxWidth,
  },
  card: {
    width: '100%',
    overflow: 'hidden',
  },
  body: {
    alignItems: 'stretch',
  },
  menuBody: {
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
  },
  menuTitle: {
    textAlign: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
  },
  flexButton: {
    flex: 1,
  },
  promptKav: {
    width: '100%',
  },
  dialogButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  menuRow: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
