import React, {useMemo, useRef, useState} from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type KeyboardTypeOptions,
  type TextInputProps,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {settingsCategories, type RootStackParamList} from '../navigation/types';
import {
  type ReadingMode,
  type ReasoningEffort,
  type SafetyLevel,
  type ThemeMode,
} from '../../domain/settings/types';
import {
  deleteAllConversations,
  useChatStore,
} from '../../features/chat/chatRuntime';
import {
  flushSettings,
  useSettingsStore,
} from '../../features/settings/settingsStore';
import {describeError} from '../../adapters/api/errors';
import {APP_VERSION} from '../../config/appConfig';
import {openExternalUrl} from '../../adapters/platform/linking';
import {showAlert} from '../primitives/dialogStore';
import {AppText} from '../primitives/AppText';
import {Button} from '../primitives/Button';
import {Card} from '../primitives/Card';
import {Divider} from '../primitives/Divider';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {ListRow} from '../primitives/ListRow';
import {DisclosureChevron, Reveal} from '../primitives/Disclosure';
import {Screen, PageHeader, ContentColumn} from '../primitives/Screen';
import {SegmentedControl} from '../primitives/SegmentedControl';
import {TextField} from '../primitives/TextField';
import {Toggle} from '../primitives/Toggle';
import {webPointer} from '../primitives/interaction';
import {useSyncedDraft} from '../hooks/useSyncedDraft';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;

const docsUrl = 'https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot/';

export function SettingsScreen({navigation}: Props) {
  const {spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const {model, themeMode, language} = useSettingsStore(
    state => state.settings,
  );
  const values: Partial<Record<keyof typeof settingsCategories, string>> = {
    api: model,
    profile: language,
    appearance: {system: '跟随系统', light: '浅色', dark: '深色'}[themeMode],
    about: APP_VERSION,
  };
  const groups = [
    ['api', 'capabilities', 'profile', 'instructions', 'appearance', 'reader'],
    ['data', 'about'],
  ] as const;
  return (
    <Screen edges={['top']}>
      <PageHeader title="设置" onBack={navigation.goBack} />
      <ScrollView contentContainerStyle={{paddingBottom: bottom + spacing.lg}}>
        <ContentColumn style={{padding: spacing.lg, gap: spacing.xl}}>
          {groups.map(group => (
            <Card padding="none" key={group[0]}>
              {group.map((category, i) => (
                <React.Fragment key={category}>
                  {i > 0 ? <Divider inset={spacing.lg} /> : null}
                  <ListRow
                    label={settingsCategories[category]}
                    testID={'settings-category-' + category}
                    value={values[category]}
                    right={<Icon name="chevronRight" tone="tertiary" />}
                    onPress={() =>
                      navigation.push('SettingsDetail', {category})
                    }
                  />
                </React.Fragment>
              ))}
            </Card>
          ))}
        </ContentColumn>
      </ScrollView>
    </Screen>
  );
}

export function SettingsDetailScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParamList, 'SettingsDetail'>) {
  const {category} = route.params;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettingsStore(state => state.settings);
  const apiKey = useSettingsStore(state => state.apiKey);
  const apiKeyError = useSettingsStore(state => state.apiKeyError);
  const savingApiKey = useSettingsStore(state => state.savingApiKey);
  const modelsLoading = useSettingsStore(state => state.modelsLoading);
  const loadModels = useSettingsStore(state => state.loadModels);
  const setApiKey = useSettingsStore(state => state.setApiKey);
  const updateSettings = useSettingsStore(state => state.updateSettings);
  const resetSettings = useSettingsStore(state => state.resetSettings);
  const conversationCount = useChatStore(state => state.conversations.length);
  const [keyDraft, setKeyDraft] = useSyncedDraft(apiKey);
  const [revealKey, setRevealKey] = useState(false);

  const web = Platform.OS === 'web';
  const keyChanged = keyDraft.trim() !== apiKey;
  const canSaveKey = !savingApiKey && (keyChanged || !!apiKeyError);
  const keyStatus = savingApiKey
    ? '正在保存…'
    : keyChanged
      ? '尚未保存'
      : apiKey
        ? web
          ? '当前页面已配置'
          : '已保存'
        : '尚未配置';
  const commitKey = () => {
    if (canSaveKey) void setApiKey(keyDraft);
  };
  const saveText = (key: 'location' | 'systemPrompt', value: string) => {
    updateSettings({[key]: value});
    void flushSettings().catch(() => undefined);
  };
  const [modelExpanded, setModelExpanded] = useState(false);
  const [modelsError, setModelsError] = useState<string>();
  const [modelInputError, setModelInputError] = useState<string>();
  const [modelDraft, setModelDraft] = useSyncedDraft(settings.model);
  const availableModels = useSettingsStore(state => state.availableModels);
  const modelOptions = useMemo(
    () =>
      availableModels.includes(settings.model)
        ? availableModels
        : [settings.model, ...availableModels],
    [availableModels, settings.model],
  );
  const fetchModels = () => {
    setModelsError(undefined);
    void loadModels().catch(error => setModelsError(describeError(error)));
  };
  const toggleModels = () => {
    const next = !modelExpanded;
    setModelExpanded(next);
    if (next) fetchModels();
  };
  const commitModelDraft = () => {
    const next = modelDraft.trim();
    if (!next) {
      setModelInputError('请输入模型名称');
      return;
    }
    setModelInputError(undefined);
    updateSettings({model: next});
  };
  const confirmClearAll = () =>
    showAlert(
      '清空全部对话',
      `将删除 ${conversationCount} 个对话，操作无法恢复。`,
      [
        {text: '取消', style: 'cancel'},
        {
          text: '清空',
          style: 'destructive',
          onPress: () =>
            void deleteAllConversations().catch(error =>
              showAlert('清空对话失败', describeError(error)),
            ),
        },
      ],
    );
  const confirmReset = () =>
    showAlert(
      '恢复默认设置',
      '仅重置模型、附加提示词与界面设置，不会删除 API Key 和对话记录。',
      [
        {text: '取消', style: 'cancel'},
        {text: '恢复', style: 'destructive', onPress: resetSettings},
      ],
    );

  return (
    <Screen edges={['top']}>
      <PageHeader
        title={settingsCategories[category]}
        onBack={navigation.goBack}
      />
      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + theme.spacing.huge,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ContentColumn
          style={{
            gap: theme.spacing.xl,
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.lg,
          }}
        >
          {category === 'api' ? (
            <Section
              footer={
                web
                  ? 'API Key 仅用于当前页面，刷新后需重新填写。'
                  : 'API Key 由系统凭据存储保护。'
              }
            >
              <View
                style={{
                  paddingHorizontal: theme.spacing.lg,
                  paddingTop: theme.spacing.md,
                }}
              >
                <TextField
                  label="DeepSeek API Key"
                  testID="settings-api-key"
                  value={keyDraft}
                  onChangeText={setKeyDraft}
                  onSubmitEditing={commitKey}
                  editable={!savingApiKey}
                  secureTextEntry={!revealKey}
                  placeholder="sk-..."
                />
                <View style={styles.row}>
                  <AppText
                    variant="footnote"
                    tone="tertiary"
                    accessibilityLiveRegion="polite"
                    style={styles.flex}
                  >
                    {keyStatus}
                  </AppText>
                  <IconButton
                    name={revealKey ? 'eyeOff' : 'eye'}
                    accessibilityLabel={
                      revealKey ? '隐藏 API Key' : '显示 API Key'
                    }
                    onPress={() => setRevealKey(value => !value)}
                  />
                  <Button
                    label="保存"
                    accessibilityLabel="保存 API Key"
                    size="sm"
                    variant="plain"
                    disabled={!canSaveKey}
                    onPress={commitKey}
                  />
                </View>
                {apiKeyError ? (
                  <AppText
                    variant="footnote"
                    tone="danger"
                    accessibilityLiveRegion="polite"
                    style={{paddingBottom: theme.spacing.md}}
                  >
                    {apiKeyError}
                  </AppText>
                ) : null}
              </View>
              <Divider inset={theme.spacing.lg} />
              <TextSetting
                label="Base URL"
                value={settings.baseUrl}
                keyboardType="url"
                onCommit={value => updateSettings({baseUrl: value})}
              />
              <Divider inset={theme.spacing.lg} />
              <ListRow
                label="模型"
                value={settings.model}
                testID="settings-model"
                accessibilityState={{expanded: modelExpanded}}
                right={<DisclosureChevron expanded={modelExpanded} />}
                onPress={toggleModels}
              />
              {modelExpanded ? (
                <Reveal>
                  <Divider inset={theme.spacing.lg} />
                  <View
                    accessibilityRole="radiogroup"
                    style={{paddingVertical: theme.spacing.sm}}
                  >
                    {modelOptions.map(model => (
                      <ModelOption
                        key={model}
                        name={model}
                        selected={model === settings.model}
                        onPress={() => updateSettings({model})}
                      />
                    ))}
                  </View>
                  {modelsLoading ? (
                    <AppText
                      variant="footnote"
                      tone="tertiary"
                      accessibilityLiveRegion="polite"
                      style={styles.modelStatus}
                    >
                      正在获取模型列表…
                    </AppText>
                  ) : null}
                  {modelsError ? (
                    <View style={[styles.row, styles.modelStatus]}>
                      <AppText
                        variant="footnote"
                        tone="danger"
                        style={styles.flex}
                      >
                        {modelsError}
                      </AppText>
                      <Button
                        label="重试"
                        variant="plain"
                        size="sm"
                        onPress={fetchModels}
                      />
                    </View>
                  ) : null}
                  <Divider inset={theme.spacing.lg} />
                  <View style={styles.customModel}>
                    <TextField
                      label="自定义模型"
                      testID="settings-model-custom"
                      value={modelDraft}
                      onChangeText={value => {
                        setModelDraft(value);
                        setModelInputError(undefined);
                      }}
                      onSubmitEditing={commitModelDraft}
                      placeholder="输入模型名称"
                    />
                    {modelInputError ? (
                      <AppText
                        variant="footnote"
                        tone="danger"
                        accessibilityLiveRegion="polite"
                      >
                        {modelInputError}
                      </AppText>
                    ) : null}
                    <View style={styles.row}>
                      <AppText
                        variant="footnote"
                        tone="tertiary"
                        style={styles.flex}
                      >
                        接口未列出的模型也可以直接填写，保存后用于下一次对话。
                      </AppText>
                      <Button
                        label="保存"
                        variant="plain"
                        size="sm"
                        onPress={commitModelDraft}
                      />
                    </View>
                  </View>
                </Reveal>
              ) : null}
            </Section>
          ) : null}

          {category === 'capabilities' ? (
            <Section footer="联网搜索与读取网页由本机直接请求 DeepSeek Search / Fetch API，按成功请求单独计费；关闭后不会向模型声明对应工具。">
              <SwitchRow
                label="深度思考"
                description="先推理再回答，适合复杂问题"
                value={settings.thinking}
                onValueChange={value => updateSettings({thinking: value})}
              />
              {settings.thinking ? (
                <Reveal>
                  <Divider inset={theme.spacing.lg} />
                  <Control label="推理强度">
                    <SegmentedControl<ReasoningEffort>
                      options={[
                        {label: '低', value: 'low'},
                        {label: '高', value: 'high'},
                        {label: '最高', value: 'max'},
                      ]}
                      value={settings.reasoningEffort}
                      onChange={value =>
                        updateSettings({reasoningEffort: value})
                      }
                    />
                  </Control>
                </Reveal>
              ) : null}
              <Divider inset={theme.spacing.lg} />
              <SwitchRow
                label="联网搜索"
                description="直接调用 DeepSeek Search API 获取搜索结果与摘要"
                testID="settings-web-search"
                value={settings.webSearch}
                onValueChange={value => updateSettings({webSearch: value})}
              />
              <Divider inset={theme.spacing.lg} />
              <SwitchRow
                label="读取网页"
                description="直接调用 DeepSeek Fetch API 读取网页正文"
                testID="settings-read-url"
                value={settings.readUrl}
                onValueChange={value => updateSettings({readUrl: value})}
              />
              <Divider inset={theme.spacing.lg} />
              <Control label="内容安全">
                <SegmentedControl<SafetyLevel>
                  options={[
                    {label: '基础风控', value: 'high'},
                    {label: 'API 默认', value: 'low'},
                  ]}
                  value={settings.safetyLevel}
                  onChange={value => updateSettings({safetyLevel: value})}
                />
              </Control>
              <Divider inset={theme.spacing.lg} />
              <SwitchRow
                label="自动生成标题"
                description="首轮对话后由模型生成简短标题"
                value={settings.autoTitle}
                onValueChange={value => updateSettings({autoTitle: value})}
              />
            </Section>
          ) : null}

          {category === 'profile' ? (
            <Section footer="每次提问都会附上日期、语言和所在地，帮助模型结合你的情况回答。">
              <Control label="语言">
                <SegmentedControl<'中文' | 'English'>
                  options={[
                    {label: '中文', value: '中文'},
                    {label: 'English', value: 'English'},
                  ]}
                  value={settings.language}
                  onChange={value => updateSettings({language: value})}
                />
              </Control>
              <Divider inset={theme.spacing.lg} />
              <TextSetting
                label="所在地"
                value={settings.location}
                placeholder="例如：上海（可留空）"
                onCommit={value => saveText('location', value)}
                submitOnly
                description={
                  web
                    ? '按回车保存。可以包含逗号，如“中国, 上海”。'
                    : '按键盘上的「完成」保存。可以包含逗号，如“中国, 上海”。'
                }
              />
            </Section>
          ) : null}

          {category === 'instructions' ? (
            <Section footer="内置系统提示词始终随请求发送；这里的内容会追加在它后面，适合补充风格、领域或回答格式要求。">
              <TextSetting
                label="附加内容"
                value={settings.systemPrompt}
                multiline
                placeholder="例如：回答时先给结论，再展开说明。"
                onCommit={value => saveText('systemPrompt', value)}
                submitOnly
                description={
                  web
                    ? '按回车保存，Shift + 回车换行。'
                    : '按键盘上的「完成」保存，点「换行」插入新行。'
                }
              />
            </Section>
          ) : null}

          {category === 'appearance' ? (
            <Section>
              <Control label="主题">
                <SegmentedControl<ThemeMode>
                  options={[
                    {label: '跟随系统', value: 'system'},
                    {label: '浅色', value: 'light'},
                    {label: '深色', value: 'dark'},
                  ]}
                  value={settings.themeMode}
                  onChange={value => updateSettings({themeMode: value})}
                />
              </Control>
            </Section>
          ) : null}

          {category === 'reader' ? (
            <Section footer="阅读器配置对所有文档生效，重新打开文档后仍然保留。">
              <Control label="行内批注">
                <SegmentedControl<ReadingMode>
                  testID="settings-reader-note"
                  options={[
                    {label: '展开', value: 'expanded'},
                    {label: '折叠', value: 'collapsed'},
                    {label: '隐藏', value: 'hidden'},
                  ]}
                  value={settings.readerNoteMode}
                  onChange={value => updateSettings({readerNoteMode: value})}
                />
              </Control>
              <Divider inset={theme.spacing.lg} />
              <SwitchRow
                label="显示插图"
                description="关闭后正文只保留插图说明"
                testID="settings-reader-images"
                value={settings.readerShowImages}
                onValueChange={value =>
                  updateSettings({readerShowImages: value})
                }
              />
              <Divider inset={theme.spacing.lg} />
              <SwitchRow
                label="显示讨论入口"
                description="关闭后正文左缘不显示讨论圆点"
                testID="settings-reader-discussions"
                value={settings.readerShowDiscussions}
                onValueChange={value =>
                  updateSettings({readerShowDiscussions: value})
                }
              />
            </Section>
          ) : null}

          {category === 'data' ? (
            <Section>
              <ActionRow
                label={`清空全部对话（${conversationCount}）`}
                onPress={confirmClearAll}
                destructive
              />
              <Divider inset={theme.spacing.lg} />
              <ActionRow label="恢复默认设置" onPress={confirmReset} />
            </Section>
          ) : null}

          {category === 'about' ? (
            <Section>
              <ListRow label="版本" value={APP_VERSION} />
              <Divider inset={theme.spacing.lg} />
              <ActionRow
                label="DeepSeek Chatbot 构建指南"
                onPress={() => openExternalUrl(docsUrl)}
              />
              <Divider inset={theme.spacing.lg} />
              <ListRow
                label="数据存储"
                description="对话事件与设置均保存在本机"
              />
            </Section>
          ) : null}
        </ContentColumn>
      </ScrollView>
    </Screen>
  );
}

function ModelOption({
  name,
  selected,
  onPress,
}: {
  name: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{checked: selected}}
      aria-checked={selected}
      onPress={onPress}
      style={({pressed}) => [
        styles.optionRow,
        webPointer,
        {
          gap: spacing.md,
          minHeight: theme.controlSize.touch,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.radio,
          {borderColor: selected ? colors.accent : colors.border},
        ]}
      >
        {selected ? (
          <View style={[styles.radioDot, {backgroundColor: colors.accent}]} />
        ) : null}
      </View>
      <AppText
        variant="body"
        style={{
          flex: 1,
          color: selected ? colors.accent : colors.text,
          fontWeight: selected ? '600' : '400',
        }}
      >
        {name}
      </AppText>
    </Pressable>
  );
}

function Section({
  footer,
  children,
}: {
  footer?: string;
  children: React.ReactNode;
}) {
  const {spacing} = useTheme();
  return (
    <View style={{gap: spacing.sm}}>
      <Card padding="none">{children}</Card>
      {footer ? (
        <AppText variant="footnote" tone="secondary">
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  testID,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
}) {
  return (
    <ListRow
      label={label}
      description={description}
      testID={testID}
      accessibilityRole="switch"
      accessibilityState={{checked: value}}
      onPress={() => onValueChange(!value)}
      right={<Toggle value={value} />}
    />
  );
}

function ActionRow({
  label,
  onPress,
  destructive,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  const {iconSize} = useTheme();
  return (
    <ListRow
      label={label}
      onPress={onPress}
      destructive={destructive}
      right={<Icon name="chevronRight" size={iconSize.sm} tone="tertiary" />}
    />
  );
}

function Control({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const {spacing} = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.sm,
      }}
    >
      <AppText variant="label">{label}</AppText>
      {children}
    </View>
  );
}

function TextSetting({
  label,
  value,
  onCommit,
  submitOnly = false,
  multiline,
  keyboardType,
  placeholder,
  description,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  submitOnly?: boolean;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  placeholder?: string;
  description?: string;
}) {
  const {spacing} = useTheme();
  const [draft, setDraft] = useSyncedDraft(value);
  const showNewline = submitOnly && multiline && Platform.OS !== 'web';
  const cursor = useRef<TextInputProps['selection']>(undefined);
  const [selection, setSelection] = useState<TextInputProps['selection']>();
  const insertNewline = () => {
    const {start, end} = cursor.current ?? {
      start: draft.length,
      end: draft.length,
    };
    const next = Math.min(start, draft.length) + 1;
    setDraft(`${draft.slice(0, start)}\n${draft.slice(end)}`);
    cursor.current = {start: next, end: next};
    setSelection(cursor.current);
  };
  return (
    <View style={{padding: spacing.lg, gap: spacing.sm, minHeight: 52}}>
      <TextField
        label={label}
        description={description}
        value={draft}
        onChangeText={setDraft}
        onBlur={submitOnly ? undefined : () => onCommit(draft)}
        onSubmitEditing={event => onCommit(event.nativeEvent.text)}
        submitOnReturn={submitOnly}
        selection={selection}
        onSelectionChange={
          showNewline
            ? event => {
                cursor.current = event.nativeEvent.selection;
                setSelection(undefined);
              }
            : undefined
        }
        accessory={
          showNewline ? (
            <Button
              label="换行"
              size="sm"
              variant="soft"
              onPress={insertNewline}
            />
          ) : undefined
        }
        multiline={multiline}
        keyboardType={keyboardType}
        placeholder={placeholder}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  flex: {flex: 1},
  modelStatus: {paddingHorizontal: 16, paddingVertical: 8},
  customModel: {paddingHorizontal: 16, paddingVertical: 12, gap: 8},
  optionRow: {flexDirection: 'row', alignItems: 'center'},
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {width: 10, height: 10, borderRadius: 5},
});
