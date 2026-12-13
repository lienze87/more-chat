import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  BackHandler,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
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
import {Button, type ButtonVariant} from './Button';
import {Divider} from './Divider';
import {Icon} from './Icon';
import {TextField} from './TextField';
import {webPointer} from './interaction';
import {
  useDialogStore,
  type DialogButton,
  type DialogRequest,
} from './dialogStore';

/** 全局弹层宿主：确认框、输入框和操作菜单共用一套队列与动画。 */
export function DialogHost() {
  const theme = useTheme();
  const current = useDialogStore(state => state.current);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const progress = useSharedValue(0);
  const closingToken = useRef(0);
  const [rendered, setRendered] = useState(current !== null);
  const [visibleRequest, setVisibleRequest] = useState<DialogRequest | null>(
    current,
  );

  if (current && current !== visibleRequest) {
    setVisibleRequest(current);
    if (!rendered) setRendered(true);
  }

  useEffect(() => {
    if (Platform.OS === 'web' || !current?.prompt) return;
    const show = Keyboard.addListener('keyboardDidShow', event =>
      setKeyboardHeight(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
      setKeyboardHeight(0);
    };
  }, [current?.prompt]);

  const finishClose = useCallback((token: number) => {
    if (closingToken.current !== token) return;
    setRendered(false);
    setVisibleRequest(null);
  }, []);

  useEffect(() => {
    if (current) {
      closingToken.current += 1;
      progress.value = withTiming(1, {
        duration: motion.duration.enter,
        easing: motion.easeOut,
      });
      return;
    }
    if (!rendered) return;
    const token = ++closingToken.current;
    progress.value = withTiming(
      0,
      {duration: motion.duration.exit, easing: motion.easeOut},
      finished => {
        if (finished) scheduleOnRN(finishClose, token);
      },
    );
  }, [current, finishClose, progress, rendered]);

  useEffect(() => {
    if (!rendered) return;
    if (Platform.OS === 'web') {
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') closeAsCancel();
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

  const backdropStyle = useAnimatedStyle(() => ({opacity: progress.value}));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{scale: 0.96 + progress.value * 0.04}],
  }));

  if (!rendered || !visibleRequest) return null;
  const request = current ?? visibleRequest;

  const layers = (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.fill,
          {backgroundColor: theme.colors.overlay},
          backdropStyle,
        ]}
      />
      <Pressable
        style={styles.fill}
        onPress={closeAsCancel}
        accessible={false}
        focusable={false}
        tabIndex={-1}
      >
        <View
          style={[
            styles.fill,
            styles.center,
            styles.cardArea,
            {paddingBottom: request.prompt ? keyboardHeight : 0},
          ]}
        >
          <Pressable
            style={styles.cardWrapper}
            onPress={() => undefined}
            accessible={false}
          >
            <Animated.View style={cardStyle}>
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
                    if (current) useDialogStore.getState().dismiss(current.id);
                  }}
                />
              </View>
            </Animated.View>
          </Pressable>
        </View>
      </Pressable>
    </>
  );

  if (Platform.OS === 'web') {
    return (
      <Modal
        visible
        transparent
        animationType="none"
        onRequestClose={closeAsCancel}
        statusBarTranslucent
      >
        <View
          accessibilityRole="dialog"
          aria-modal
          aria-label={request.title}
          style={styles.flex}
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
        if (!value) closeAsCancel();
      }}
    >
      <Portal>
        {/*
          PortalHost 是 AppRoot 的直接子节点，导航容器会吃掉 flex 空间；
          这里必须绝对定位盖住整屏，否则弹层会和页面各占一半高度。
        */}
        <Content
          accessible={false}
          accessibilityLabel={request.title}
          style={styles.surface}
        >
          {layers}
        </Content>
      </Portal>
    </Root>
  );
}

/** 取消语义：有取消按钮时走取消，输入框直接关，单按钮提示视为确认。 */
function closeAsCancel(): void {
  const {current, dismiss} = useDialogStore.getState();
  if (!current) return;
  const cancel = current.buttons.find(button => button.style === 'cancel');
  if (cancel) {
    dismiss(current.id, cancel);
    return;
  }
  if (current.prompt) {
    dismiss(current.id);
    return;
  }
  if (current.buttons.length === 1) dismiss(current.id, current.buttons[0]);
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
  const {height} = useWindowDimensions();
  if (request.prompt) {
    // key 让队列里的下一个输入框重新挂载，不复用上一个的草稿与校验错误。
    return <PromptBody key={request.id} request={request} onClose={onClose} />;
  }

  const isMenu = request.buttons.length > 2;
  const actions = request.buttons.filter(button => button.style !== 'cancel');
  const cancel = request.buttons.find(button => button.style === 'cancel');
  const danger =
    request.tone === 'danger' ||
    actions.some(button => button.style === 'destructive');

  const body = (
    <View>
      <View
        style={[
          styles.body,
          {padding: spacing.xl, gap: spacing.sm},
          isMenu ? styles.menuBody : null,
        ]}
      >
        <View style={styles.titleRow}>
          {danger && !isMenu ? (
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
              <MenuRow button={button} onSelect={onSelect} />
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
              <MenuRow button={cancel} onSelect={onSelect} />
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
              <Button
                label={cancel.text}
                variant="secondary"
                fullWidth
                disabled={cancel.disabled}
                onPress={() => onSelect(cancel)}
              />
            </View>
          ) : null}
          {actions.map((button, index) => (
            <View key={`${button.text}-${index}`} style={styles.flexButton}>
              <Button
                label={button.text}
                variant={buttonVariant(button)}
                fullWidth
                disabled={button.disabled}
                onPress={() => onSelect(button)}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
  return isMenu ? (
    <ScrollView
      style={{maxHeight: height - spacing.xxl * 2}}
      keyboardShouldPersistTaps="handled"
    >
      {body}
    </ScrollView>
  ) : (
    body
  );
}

function buttonVariant(button: DialogButton): ButtonVariant {
  return button.style === 'destructive' ? 'danger' : 'primary';
}

function MenuRow({
  button,
  onSelect,
}: {
  button: DialogButton;
  onSelect: (button: DialogButton) => void;
}) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const destructive = button.style === 'destructive';
  const tone = destructive
    ? colors.danger
    : button.selected
      ? colors.accent
      : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.text}
      accessibilityState={{
        disabled: button.disabled,
        selected: button.selected,
      }}
      // react-native-web 不读 accessibilityState，选中语义要靠 aria-selected 才生效。
      aria-selected={button.selected ?? false}
      disabled={button.disabled}
      onPress={() => onSelect(button)}
      style={({pressed}) => [
        styles.menuRow,
        webPointer,
        {
          backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
          paddingVertical: spacing.lg,
          paddingHorizontal: spacing.lg,
          opacity: button.disabled ? 0.45 : 1,
        },
      ]}
    >
      {/* 图标与文字整组居中；勾选浮在行尾，避免选中项文字被挤偏。 */}
      <View
        style={[
          styles.menuContent,
          {gap: spacing.sm, paddingHorizontal: spacing.huge},
        ]}
      >
        {button.icon ? (
          <Icon
            name={button.icon}
            size={theme.iconSize.md}
            tone={
              destructive ? 'danger' : button.selected ? 'accent' : 'secondary'
            }
          />
        ) : null}
        <AppText
          variant="body"
          align="center"
          style={{
            flexShrink: 1,
            color: tone,
            fontWeight: destructive || button.selected ? '600' : '500',
          }}
        >
          {button.text}
        </AppText>
      </View>
      {button.selected ? (
        <View style={[styles.menuAccessory, {right: spacing.lg}]}>
          <Icon name="checkmark" size={theme.iconSize.sm} tone="accent" />
        </View>
      ) : null}
    </Pressable>
  );
}

function PromptBody({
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

  if (!prompt) return null;
  const submit = () => {
    const next = value.trim();
    if (!next) return;
    const validationError = prompt.validate?.(next);
    if (validationError) {
      setError(validationError);
      return;
    }
    prompt.onSubmit(next);
    onClose();
  };

  return (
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
  );
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  fill: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
  // Modal / Portal 的挂载层可能是 pointer-events: none，这里重新打开。
  surface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    pointerEvents: 'auto',
  },
  center: {alignItems: 'center', justifyContent: 'center'},
  cardArea: {paddingHorizontal: 24, paddingVertical: 24},
  cardWrapper: {width: '100%', maxWidth: layout.dialogMaxWidth},
  card: {width: '100%', overflow: 'hidden'},
  body: {alignItems: 'stretch'},
  menuBody: {alignItems: 'center'},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  title: {flex: 1},
  menuTitle: {textAlign: 'center'},
  buttonRow: {flexDirection: 'row'},
  flexButton: {flex: 1},
  menuRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  menuAccessory: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
});
