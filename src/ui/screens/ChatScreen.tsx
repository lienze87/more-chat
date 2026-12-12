import React, {useCallback, useEffect, useState} from 'react';
import {
  BackHandler,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {FadeIn, FadeOut} from 'react-native-reanimated';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../navigation/types';
import {
  clearMessages,
  deleteConversation,
  isConversationBlocked,
  latestConversationId,
  regenerateFrom,
  retryFailedReply,
  RunCommitError,
  sendMessage,
  sortConversationsByRecency,
  stopStreaming,
  useChatStore,
} from '../../features/chat/chatRuntime';
import {useSettingsStore} from '../../features/settings/settingsStore';
import {MissingApiKeyError, describeError} from '../../adapters/api/errors';
import {showAlert} from '../primitives/dialogStore';
import {AssistantMessageView} from '../components/AssistantMessageView';
import {ChatComposer} from '../components/ChatComposer';
import {ConversationDrawer} from '../components/ConversationDrawer';
import {Logo} from '../components/Logo';
import {AppText} from '../primitives/AppText';
import {Button} from '../primitives/Button';
import {EmptyState} from '../primitives/EmptyState';
import {IconButton} from '../primitives/IconButton';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {useChatAutoScroll} from '../hooks/useChatAutoScroll';
import {useKeyboardInset} from '../hooks/useKeyboardInset';
import {useTheme} from '../theme/ThemeProvider';
import {useReader} from '../hooks/useReader';
import {ReaderFrame} from '../components/reading/ReaderFrame';
import {
  AnnotationPanel,
  MarkConfirmation,
} from '../components/reading/AnnotationPanel';
import {AnnotationSummary} from '../components/reading/AnnotationSummary';
import {ReadingBar} from '../components/reading/ReadingBar';
import {arxivProvider} from '../../adapters/api/arxiv';
import {paper} from '../../features/reading/library';
import {answerReferences, readingContext} from '../../features/reading/context';
import {motion} from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'Chat'>;

/**
 * 首页：当前对话的消息流 + 输入区。
 *
 * 对话列表收进左侧抽屉，页面本身始终停留在某一段对话上；启动后的首个
 * 对话由 `ensureLaunchConversation` 在 hydration 之后准备好。
 */
export function ChatScreen({navigation, route}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const [activeId, setActiveId] = useState<string | null>(
    () => latestConversationId() ?? null,
  );
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [importing, setImporting] = useState(false);
  const [input, setInput] = useState('');
  const {keyboardVisible, webKeyboardInset} = useKeyboardInset();
  const {
    listRef,
    following,
    scrollToBottom,
    handleScroll,
    beginUserScroll,
    stopUserScroll,
    resumeFollowing,
    resetFollowing,
  } = useChatAutoScroll();

  // 选中对话被删除（例如设置页清空全部）时自动回退到最近一段对话。
  const conversation = useChatStore(
    state =>
      state.conversations.find(item => item.id === activeId) ??
      state.conversations[0],
  );
  const streaming = useChatStore(state => state.streaming);
  const createConversation = useChatStore(state => state.createConversation);
  const renameConversation = useChatStore(state => state.renameConversation);

  const apiKey = useSettingsStore(state => state.apiKey);

  const isStreaming = streaming?.conversationId === conversation?.id;
  const messages = conversation?.messages ?? [];
  const reader = useReader(conversation?.id, messages, index => {
    beginUserScroll();
    requestAnimationFrame(() =>
      listRef.current?.scrollToIndex({index, animated: false}),
    );
  });
  const revision = route.params?.revision;
  useEffect(() => {
    if (revision && conversation?.id) {
      navigation.setParams({revision: undefined});
      void reader.openRevision(revision);
    }
  }, [revision, conversation?.id, navigation, reader]);
  const split = reader.doc && reader.wide;
  const hidden = reader.doc && !split && reader.panel === 'closed';
  const showWelcome = messages.length === 0;
  const showJumpToLatest = !following && !showWelcome;

  useEffect(() => {
    if (!drawerVisible) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setDrawerVisible(false);
        return true;
      },
    );
    return () => subscription.remove();
  }, [drawerVisible]);

  const promptForApiKey = useCallback(() => {
    showAlert('需要 API Key', '请先在设置中填写 DeepSeek API Key。', [
      {text: '去设置', onPress: () => navigation.navigate('Settings')},
      {text: '取消', style: 'cancel'},
    ]);
  }, [navigation]);

  const selectConversation = useCallback(
    (conversationId: string) => {
      Keyboard.dismiss();
      setDrawerVisible(false);
      setInput('');
      resetFollowing();
      setActiveId(conversationId);
    },
    [resetFollowing],
  );

  const createAndSelect = useCallback(async () => {
    try {
      setActiveId((await createConversation()).id);
    } catch (error) {
      showAlert('新建对话失败', describeError(error));
    }
  }, [createConversation]);

  const startNewConversation = useCallback(async () => {
    Keyboard.dismiss();
    setDrawerVisible(false);
    setInput('');
    resetFollowing();
    if (
      conversation &&
      conversation.messages.length === 0 &&
      !isConversationBlocked(conversation.id)
    ) {
      return;
    }
    await createAndSelect();
  }, [conversation, createAndSelect, resetFollowing]);

  const removeConversation = useCallback(
    async (conversationId: string) => {
      try {
        await deleteConversation(conversationId);
      } catch (error) {
        showAlert('删除对话失败', describeError(error));
        return;
      }
      if (conversationId !== activeId) {
        return;
      }
      const remaining = useChatStore.getState().conversations;
      const next = sortConversationsByRecency(remaining)[0];
      setInput('');
      resetFollowing();
      if (next) {
        setActiveId(next.id);
        return;
      }
      await createAndSelect();
    },
    [activeId, createAndSelect, resetFollowing],
  );

  const openFile = useCallback(
    (path: string) => {
      Keyboard.dismiss();
      navigation.navigate('FilePreview', {path});
    },
    [navigation],
  );

  const submit = useCallback(
    async (override?: string) => {
      const text = (override ?? input).trim();
      if (!text || !conversation || isStreaming || importing) {
        return;
      }
      // 另一个对话还在流式生成时，chatRuntime 会拒绝新请求，这里提前给出提示。
      const running = useChatStore.getState().streaming;
      if (running && running.conversationId !== conversation.id) {
        showAlert('正在生成回答', '另一个对话仍在生成，请先停止再发送。');
        return;
      }
      if (!apiKey.trim()) {
        promptForApiKey();
        return;
      }
      const conversationId = conversation.id;
      const snapshot = reader.snapshot();
      const url = arxivProvider.findInMessage(text);
      const selection = reader.selection;
      if (reader.doc) {
        reader.clear();
        if (reader.panel === 'closed') reader.setPanel('half');
      }
      if (!override) setInput('');
      resumeFollowing();
      try {
        if (url && !snapshot) setImporting(true);
        const context =
          snapshot ??
          (url
            ? readingContext(await paper(url), {first: 0, last: 0, fraction: 0})
            : undefined);
        setImporting(false);
        await sendMessage(conversationId, text, context);
      } catch (error) {
        setImporting(false);
        if (!(error instanceof RunCommitError && error.inputCommitted)) {
          if (!override) setInput(draft => draft || text);
          if (selection) reader.setSelection(selection);
        }
        if (error instanceof MissingApiKeyError) {
          promptForApiKey();
        } else {
          showAlert('发送失败', describeError(error));
        }
      }
    },
    [
      apiKey,
      reader,
      conversation,
      input,
      importing,
      isStreaming,
      promptForApiKey,
      resumeFollowing,
    ],
  );

  const retryReply = useCallback(
    (messageId: string, retry: boolean) => {
      if (!conversation) {
        return;
      }
      const run = () =>
        (retry ? retryFailedReply : regenerateFrom)(
          conversation.id,
          messageId,
        ).catch(error => {
          if (error instanceof MissingApiKeyError) {
            promptForApiKey();
          } else {
            showAlert(
              retry ? '重试失败' : '重新生成失败',
              describeError(error),
            );
          }
        });
      if (!retry && conversation.messages.at(-1)?.id !== messageId) {
        showAlert('重新生成回答', '重新生成会替换这条回复并删除之后的消息。', [
          {text: '取消', style: 'cancel'},
          {text: '重新生成', style: 'destructive', onPress: run},
        ]);
        return;
      }
      void run();
    },
    [conversation, promptForApiKey],
  );

  const header = reader.doc ? (
    <PageHeader
      title={reader.doc.title}
      onBack={reader.close}
      trailing={
        <>
          {reader.previous ? (
            <IconButton
              name="returnPosition"
              tone="accent"
              accessibilityLabel="返回阅读位置"
              testID="reader-return"
              onPress={reader.previous}
            />
          ) : null}
          <IconButton
            name="annotations"
            accessibilityLabel="查看标注"
            testID="reader-marks"
            disabled={!reader.ready}
            onPress={() => {
              Keyboard.dismiss();
              reader.setSheet({});
            }}
          />
          <IconButton
            name="contents"
            accessibilityLabel="文章目录"
            disabled={!reader.ready}
            testID={reader.ready ? 'reader-contents' : undefined}
            onPress={reader.contents}
          />
        </>
      }
    />
  ) : (
    <PageHeader
      title={conversation?.title ?? 'MoreChat'}
      leading={
        <IconButton
          name="menu"
          tone="primary"
          size="md"
          accessibilityLabel="打开对话列表"
          testID="open-drawer"
          onPress={() => {
            Keyboard.dismiss();
            setDrawerVisible(true);
          }}
        />
      }
      trailing={
        <>
          <IconButton
            name="book"
            accessibilityLabel="协同阅读"
            testID="open-reader"
            disabled={reader.loading}
            onPress={() =>
              void reader.menu(input, () => navigation.navigate('Library'))
            }
          />
          <IconButton
            name="plus"
            tone="primary"
            size="md"
            accessibilityLabel="新建对话"
            testID="new-conversation"
            onPress={() => {
              void startNewConversation();
            }}
          />
        </>
      }
    />
  );
  const drawer = (
    <ConversationDrawer
      visible={drawerVisible}
      activeId={conversation?.id ?? null}
      onClose={() => setDrawerVisible(false)}
      onSelect={selectConversation}
      onDelete={removeConversation}
      onRename={(id, title) => {
        void renameConversation(id, title).catch(error =>
          showAlert('重命名失败', describeError(error)),
        );
      }}
      onClearMessages={id => {
        void clearMessages(id).catch(error =>
          showAlert('清空消息失败', describeError(error)),
        );
      }}
      onOpenFiles={() => {
        setDrawerVisible(false);
        navigation.navigate('Files');
      }}
      onOpenSettings={() => {
        setDrawerVisible(false);
        navigation.navigate('Settings');
      }}
    />
  );

  if (!conversation) {
    return (
      <Screen edges={['top']} background="surface">
        {header}
        <View style={styles.emptyWrap}>
          <EmptyState
            artwork={<Logo size={44} />}
            title="还没有对话"
            description="点击右上角的「+」开始聊天。"
          />
        </View>
        {drawer}
      </Screen>
    );
  }

  return (
    <Screen edges={['top']} background="surface">
      {header}

      {/*
        键盘避让：Android 新版 edge-to-edge 下 `adjustResize` 不再缩小窗口，
        键盘会直接盖住输入框；两端统一用 padding 把内容顶上去。
      */}
      <KeyboardAvoidingView
        style={[
          styles.flex,
          Platform.OS === 'web' && {paddingBottom: webKeyboardInset},
        ]}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <View style={{flex: 1, flexDirection: split ? 'row' : 'column'}}>
          {reader.doc ? (
            <View
              style={{
                flex: 1,
                display: !split && reader.panel === 'full' ? 'none' : 'flex',
              }}
            >
              <ReaderFrame
                key={reader.doc.revision}
                html={reader.html}
                send={reader.send}
                receive={reader.receive}
              />
            </View>
          ) : null}
          <View style={hidden ? undefined : styles.flex}>
            {reader.loading || importing ? (
              <AppText tone="secondary" align="center">
                正在打开文档…
              </AppText>
            ) : null}
            {reader.doc ? (
              <ReadingBar reader={reader} ask={text => void submit(text)} />
            ) : null}
            <ContentColumn style={hidden ? {display: 'none'} : styles.flex}>
              <View style={styles.flex}>
                <FlatList
                  key={conversation.id}
                  ref={listRef}
                  data={messages}
                  keyExtractor={item => item.id}
                  style={styles.flex}
                  contentContainerStyle={[
                    {
                      paddingHorizontal: theme.spacing.lg,
                      paddingTop: theme.spacing.lg,
                      paddingBottom: theme.spacing.md,
                    },
                    showWelcome ? styles.listContentWelcome : null,
                  ]}
                  ListEmptyComponent={
                    <View style={styles.welcome}>
                      {!reader.doc ? <Logo size={32} /> : null}
                      <AppText
                        variant="body"
                        tone="secondary"
                        style={{marginTop: theme.spacing.xl}}
                      >
                        {reader.doc
                          ? reader.selection
                            ? '已引用选文，可以直接提问'
                            : '选中原文后，可以针对段落提问'
                          : '今天想从哪里开始？'}
                      </AppText>
                    </View>
                  }
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  onScrollToIndexFailed={({index, averageItemLength}) => {
                    listRef.current?.scrollToOffset({
                      offset: index * averageItemLength,
                      animated: false,
                    });
                  }}
                  onContentSizeChange={scrollToBottom}
                  onLayout={scrollToBottom}
                  onScroll={handleScroll}
                  onScrollBeginDrag={beginUserScroll}
                  onScrollEndDrag={stopUserScroll}
                  onMomentumScrollBegin={beginUserScroll}
                  onMomentumScrollEnd={stopUserScroll}
                  scrollEventThrottle={16}
                  showsVerticalScrollIndicator={false}
                  renderItem={({item, index}) => {
                    if (item.role === 'user') {
                      return (
                        <View style={styles.userRow}>
                          <View
                            style={{
                              maxWidth: '86%',
                              backgroundColor: theme.colors.userBubble,
                              borderRadius: theme.radius.lg,
                              borderBottomRightRadius: theme.radius.xs,
                              paddingHorizontal: theme.spacing.lg,
                              paddingVertical: theme.spacing.md,
                            }}
                          >
                            {item.reading ? (
                              <AppText
                                accessibilityRole="link"
                                testID="reader-source"
                                style={{
                                  textDecorationLine: 'underline',
                                  marginBottom: theme.spacing.xs,
                                }}
                                numberOfLines={2}
                                variant="footnote"
                                tone="userBubble"
                                onPress={() => {
                                  const reading = item.reading!;
                                  void reader.reference(
                                    reading,
                                    reading.selection?.first ??
                                      reading.visible[0],
                                  );
                                }}
                              >
                                {item.reading.quote ||
                                  '打开原文 · ' + item.reading.title}
                              </AppText>
                            ) : null}
                            <AppText tone="userBubble">{item.content}</AppText>
                          </View>
                        </View>
                      );
                    }
                    const user = messages[index - 1];
                    const reading =
                      user?.role === 'user' ? user.reading : undefined;
                    const references = new Map<string, () => void>();
                    for (const [ref, target] of answerReferences(
                      item,
                      reading,
                    )) {
                      references.set(
                        ref,
                        () =>
                          void reader.openRevision(
                            target.revision,
                            target.index,
                          ),
                      );
                    }
                    return (
                      <View style={{marginBottom: theme.spacing.lg}}>
                        <AssistantMessageView
                          message={item}
                          references={references}
                          onOpenRevision={reader.openRevision}
                          onOpenLibrary={() => navigation.navigate('Library')}
                          isStreaming={
                            isStreaming && item.id === streaming?.messageId
                          }
                          onRegenerate={() =>
                            retryReply(item.id, item.status === 'error')
                          }
                          onOpenFile={openFile}
                        />
                        <AnnotationSummary
                          message={item}
                          reading={reading}
                          messages={messages}
                          openGroup={reader.openGroup}
                        />
                      </View>
                    );
                  }}
                />
                {showJumpToLatest ? (
                  // 背景与边框放在外层，按压时只让图标变淡，避免浮层变半透明透出消息文字。
                  // 聊天页底色是 surface，浮层用 accentSoft 才能在浅色下与背景分离。
                  <Animated.View
                    entering={FadeIn.duration(motion.duration.enter).easing(
                      motion.easeOut,
                    )}
                    exiting={FadeOut.duration(motion.duration.exit).easing(
                      motion.easeOut,
                    )}
                    style={[
                      styles.jumpToLatest,
                      {
                        right: theme.spacing.lg,
                        bottom: theme.spacing.md,
                        backgroundColor: theme.colors.accentSoft,
                        borderColor: theme.colors.accentBorder,
                        borderRadius: theme.radius.pill,
                      },
                    ]}
                  >
                    <IconButton
                      name="chevronDown"
                      accessibilityLabel="回到最新"
                      tone="accent"
                      iconSize={theme.iconSize.lg}
                      onPress={resumeFollowing}
                    />
                  </Animated.View>
                ) : null}
              </View>
            </ContentColumn>

            {!apiKey.trim() && !hidden ? (
              <ContentColumn>
                <Button
                  label="配置 API Key"
                  icon="key"
                  variant="plain"
                  size="sm"
                  onPress={() => navigation.navigate('Settings')}
                  style={{marginHorizontal: theme.spacing.xs}}
                />
              </ContentColumn>
            ) : null}

            <ContentColumn>
              {arxivProvider.resolve(input) && !reader.doc ? (
                <Button
                  label="打开原文"
                  testID="open-arxiv"
                  icon="book"
                  variant="plain"
                  onPress={() => void reader.openPaper(input)}
                />
              ) : null}
              <ChatComposer
                placeholder={
                  reader.doc
                    ? reader.selection
                      ? '针对选文提问…'
                      : '询问这篇文章…'
                    : undefined
                }
                onFocus={() => {
                  if (hidden) reader.setPanel('half');
                }}
                value={input}
                onChangeText={setInput}
                onSend={() => submit()}
                onStop={stopStreaming}
                streaming={isStreaming}
                bottomInset={
                  keyboardVisible || webKeyboardInset > 0 ? 0 : insets.bottom
                }
              />
            </ContentColumn>
          </View>
        </View>
      </KeyboardAvoidingView>

      {reader.sheet ? (
        <AnnotationPanel
          key={reader.sheet.groupId ?? reader.sheet.kind ?? 'list'}
          reader={reader}
        />
      ) : null}
      <MarkConfirmation />
      {drawer}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  listContentWelcome: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  jumpToLatest: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  welcome: {
    alignItems: 'center',
  },
  userRow: {
    alignItems: 'flex-end',
    marginBottom: 16,
  },
});
