import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  StyleSheet,
  View,
} from 'react-native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {WebView, type WebViewProps} from 'react-native-webview';
import {createId} from '../../adapters/platform/ids';
import {describeError} from '../../adapters/api/errors';
import {INTERACTION_LIMITS, MAX_INPUT_LENGTH} from '../../config/appConfig';
import {sendMessage, useChatStore} from '../../features/chat/chatRuntime';
import {
  createPageBridge,
  type PageCommand,
} from '../../features/interaction/pageBridge';
import {pageDocument} from '../../features/interaction/pageDocument';
import {loadGeneratedHtml} from '../../features/interaction/pageTools';
import type {RootStackParamList} from '../navigation/types';
import {AppText} from '../primitives/AppText';
import {EmptyState} from '../primitives/EmptyState';
import {IconButton} from '../primitives/IconButton';
import {PageHeader, Screen} from '../primitives/Screen';
import {TextField} from '../primitives/TextField';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Interaction'>;
const Viewer = WebView as unknown as React.ComponentType<
  WebViewProps & React.RefAttributes<WebView>
>;

export function InteractionScreen({navigation, route}: Props) {
  const {conversationId, messageId, segmentIndex} = route.params;
  const {colors, spacing} = useTheme();
  const viewer = useRef<WebView>(null);
  const active = useRef<AbortController | null>(null);
  const [source, setSource] = useState<{html: string}>();
  const [failure, setFailure] = useState('');
  const [ready, setReady] = useState(false);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [assistantId, setAssistantId] = useState<string>();
  const response = useChatStore(state =>
    state.conversations
      .find(c => c.id === conversationId)
      ?.messages.find(m => m.id === assistantId),
  );

  const [bridge] = useState(createPageBridge);
  const post = useCallback((command: PageCommand) => {
    viewer.current?.injectJavaScript(
      'document.querySelector("iframe").contentWindow.postMessage(' +
        JSON.stringify(command) +
        ', "*");true;',
    );
  }, []);

  const stop = useCallback(() => {
    if (!active.current) return;
    active.current.abort();
    active.current = null;
    post({version: 0});
    setBusy(false);
    setAssistantId(undefined);
    setNotice('已交给你操作');
  }, [post]);

  useEffect(() => {
    let mounted = true;
    const conversation = useChatStore
      .getState()
      .conversations.find(item => item.id === conversationId);
    const message = conversation?.messages.find(item => item.id === messageId);
    const segment =
      message?.role === 'assistant' && message.segments[segmentIndex];
    loadGeneratedHtml(
      segment && segment.kind === 'client_tool' ? segment.call : undefined,
    )
      .then(file => {
        if (mounted) setSource({html: pageDocument(file.content)});
        return;
      })
      .catch(error => {
        if (mounted) setFailure(describeError(error));
      });
    const app = AppState.addEventListener('change', state => {
      if (state !== 'active') stop();
    });
    const unsubscribe = navigation.addListener('blur', stop);
    return () => {
      mounted = false;
      unsubscribe();
      app.remove();
      stop();
    };
  }, [conversationId, messageId, segmentIndex, navigation, stop]);

  useEffect(() => {
    if (ready || !source) return;
    const timer = setTimeout(
      () => setFailure('页面加载超时，请返回后重新打开。'),
      INTERACTION_LIMITS.timeoutMs,
    );
    return () => clearTimeout(timer);
  }, [ready, source]);

  async function submit() {
    const text = input.trim();
    if (!ready || !text) return;
    stop();
    Keyboard.dismiss();
    const controller = new AbortController();
    active.current = controller;
    const id = createId('msg');
    setInput('');
    setNotice('');
    setAssistantId(id);
    setBusy(true);
    try {
      await sendMessage(conversationId, text, {
        controller,
        read: (action, signal) =>
          bridge.read(action, signal, post, () => {
            controller.abort();
            setNotice('页面响应超时，请检查操作结果后重试。');
          }),
        assistantId: id,
      });
    } catch (error) {
      if (active.current === controller && !controller.signal.aborted) {
        setNotice(describeError(error));
        setInput(draft => draft || text);
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  function failed() {
    stop();
    setFailure('页面已停止响应，请返回后重新打开。');
  }
  const answer = response?.role === 'assistant' ? response : undefined;
  const latest = answer?.segments.findLast(segment => segment.kind === 'text');
  const sentence = latest?.text
    .trim()
    .match(/[^。？！!?\n]+[。？！!?]*/g)
    ?.at(-1);
  const status =
    notice ||
    answer?.error ||
    answer?.refusal ||
    sentence ||
    (busy ? '正在查看页面…' : '你可以直接操作页面，或输入指令');

  return (
    <Screen edges={['top', 'bottom']} background="surface">
      <PageHeader
        title="一起操作"
        onBack={() => {
          stop();
          navigation.goBack();
        }}
      />
      {failure ? (
        <EmptyState
          fill
          title="无法打开互动页面"
          description={failure}
          action={{label: '返回会话', onPress: () => navigation.goBack()}}
        />
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          <View style={styles.flex} onTouchStart={stop}>
            {source ? (
              <Viewer
                ref={viewer}
                testID="interaction-page"
                source={source}
                originWhitelist={['*']}
                onShouldStartLoadWithRequest={({url}) =>
                  url === 'about:blank' || url === 'about:srcdoc'
                }
                onMessage={({nativeEvent}) => {
                  const event = bridge.message(nativeEvent.data);
                  if (event === 'ready') setReady(true);
                  if (event === 'takeover') stop();
                }}
                onContentProcessDidTerminate={failed}
                onRenderProcessGone={failed}
                onError={failed}
                allowFileAccess={false}
                allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false}
                domStorageEnabled={false}
                cacheEnabled={false}
                thirdPartyCookiesEnabled={false}
                mixedContentMode="never"
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                style={{backgroundColor: colors.htmlPreviewCanvas}}
              />
            ) : null}
          </View>
          <View
            style={{
              padding: spacing.md,
              gap: spacing.sm,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
            }}
          >
            <AppText
              testID="interaction-reply"
              variant="footnote"
              numberOfLines={3}
              tone={answer?.error ? 'danger' : 'secondary'}
            >
              {ready ? status : '正在打开页面…'}
            </AppText>
            <View style={[styles.row, {gap: spacing.sm}]}>
              <View style={styles.flex}>
                <TextField
                  testID="interaction-input"
                  placeholder="输入指令"
                  value={input}
                  onChangeText={setInput}
                  editable={ready}
                  maxLength={MAX_INPUT_LENGTH}
                  submitOnReturn
                  onSubmitEditing={submit}
                />
              </View>
              {busy ? (
                <IconButton
                  testID="interaction-stop"
                  name="stop"
                  accessibilityLabel="停止并接管"
                  tone="primary"
                  onPress={stop}
                />
              ) : null}
              <IconButton
                testID="interaction-send"
                name="send"
                accessibilityLabel="发送指令"
                variant="filled"
                disabled={!ready || !input.trim()}
                onPress={submit}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center'},
});
