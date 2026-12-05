import React, {useState} from 'react';
import {Platform, ScrollView, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../navigation/types';
import {
  type ReasoningEffort,
  type SafetyLevel,
  type ThemeMode,
} from '../../domain/settings/types';
import {MODEL_PRESETS} from '../../domain/settings/models';
import {useChatStore} from '../../features/chat/chatStore';
import {deleteAllConversations} from '../../features/chat/chatEngine';
import {
  flushSettings,
  useSettingsStore,
} from '../../features/settings/settingsStore';
import {describeError} from '../../adapters/api/errors';
import {APP_VERSION} from '../../config/appConfig';
import {openExternalUrl} from '../../adapters/platform/linking';
import {openPrompt, showAlert} from '../primitives/dialogStore';
import {DropdownMenu} from '../primitives/DropdownMenu';
import {
  ActionRow,
  Divider,
  Section,
  SegmentedControl,
  SettingsTextField,
  SettingRow,
  SwitchRow,
} from '../components/Settings';
import {AppText} from '../primitives/AppText';
import {Button} from '../primitives/Button';
import {Reveal} from '../primitives/Disclosure';
import {IconButton} from '../primitives/IconButton';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {TextField} from '../primitives/TextField';
import {useSyncedDraft} from '../hooks/useSyncedDraft';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;

const openDocs = () => {
  openExternalUrl(
    'https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot/',
  );
};

/** 设置页：接口、对话能力、用户信息、提示词、外观、数据、关于。 */
export function SettingsScreen({navigation}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettingsStore(state => state.settings);
  const apiKey = useSettingsStore(state => state.apiKey);
  const apiKeyError = useSettingsStore(state => state.apiKeyError);
  const savingApiKey = useSettingsStore(state => state.savingApiKey);
  const setApiKey = useSettingsStore(state => state.setApiKey);
  const updateSettings = useSettingsStore(state => state.updateSettings);
  const resetSettings = useSettingsStore(state => state.resetSettings);
  const conversationCount = useChatStore(state => state.conversations.length);

  const [keyDraft, setKeyDraft] = useSyncedDraft(apiKey);
  const [revealKey, setRevealKey] = useState(false);

  const keyChanged = keyDraft.trim() !== apiKey;
  const canSaveKey = !savingApiKey && (keyChanged || !!apiKeyError);

  const commitKey = () => {
    if (canSaveKey) {
      void setApiKey(keyDraft);
    }
  };
  const saveTextSetting = (key: 'location' | 'systemPrompt', value: string) => {
    updateSettings({[key]: value});
    void flushSettings().catch(() => undefined);
  };
  const web = Platform.OS === 'web';
  const savedKeyStatus = apiKey
    ? web
      ? '当前页面已配置'
      : '已保存'
    : '尚未配置';
  const keyStatus = savingApiKey
    ? '正在保存…'
    : keyChanged
      ? '尚未保存'
      : savedKeyStatus;

  const editModel = () =>
    openPrompt({
      title: '自定义模型',
      prompt: {
        label: '模型名称',
        initialValue: settings.model,
        submitText: '保存',
        onSubmit: model => updateSettings({model}),
      },
    });

  const confirmClearAll = () => {
    showAlert(
      '清空全部对话',
      `将删除 ${conversationCount} 个对话，操作无法恢复。`,
      [
        {text: '取消', style: 'cancel'},
        {
          text: '清空',
          style: 'destructive',
          onPress: () => {
            void deleteAllConversations().catch(error =>
              showAlert('清空对话失败', describeError(error)),
            );
          },
        },
      ],
    );
  };

  const confirmReset = () => {
    showAlert(
      '恢复默认设置',
      '仅重置模型、附加提示词与界面设置，不会删除 API Key 和对话记录。',
      [
        {text: '取消', style: 'cancel'},
        {text: '恢复', style: 'destructive', onPress: () => resetSettings()},
      ],
    );
  };

  return (
    <Screen edges={['top']}>
      <PageHeader title="设置" onBack={() => navigation.goBack()} />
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
          <Section
            title="接口"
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
              <View style={styles.inlineRow}>
                <AppText
                  variant="footnote"
                  tone="tertiary"
                  accessibilityLiveRegion="polite"
                  style={styles.keyStatus}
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
            <Divider />
            <SettingsTextField
              label="Base URL"
              value={settings.baseUrl}
              keyboardType="url"
              onCommit={value => updateSettings({baseUrl: value})}
            />
            <Divider />
            <DropdownMenu
              label="模型"
              value={settings.model}
              selection={{
                value: settings.model,
                options: MODEL_PRESETS,
                onChange: model => updateSettings({model}),
              }}
              actions={[
                {label: '自定义模型', icon: 'code', onSelect: editModel},
              ]}
            />
          </Section>

          <Section
            title="对话能力"
            footer="联网搜索与阅读链接由本机直接请求 DeepSeek Search / Fetch API，按成功请求单独计费；关闭后不会向模型声明对应工具。"
          >
            <SwitchRow
              label="深度思考"
              description="先推理再回答，适合复杂问题"
              value={settings.thinking}
              onValueChange={value => updateSettings({thinking: value})}
            />
            {settings.thinking ? (
              <Reveal>
                <Divider />
                <ControlBlock label="推理强度">
                  <SegmentedControl<ReasoningEffort>
                    options={[
                      {label: '低', value: 'low'},
                      {label: '高', value: 'high'},
                      {label: '最高', value: 'max'},
                    ]}
                    value={settings.reasoningEffort}
                    onChange={value => updateSettings({reasoningEffort: value})}
                  />
                </ControlBlock>
              </Reveal>
            ) : null}
            <Divider />
            <SwitchRow
              label="联网搜索"
              description="直接调用 DeepSeek Search API 获取搜索结果与摘要"
              testID="settings-web-search"
              value={settings.webSearch}
              onValueChange={value => updateSettings({webSearch: value})}
            />
            <Divider />
            <SwitchRow
              label="阅读链接"
              description="直接调用 DeepSeek Fetch API 读取网页正文"
              testID="settings-read-url"
              value={settings.readUrl}
              onValueChange={value => updateSettings({readUrl: value})}
            />
            <Divider />
            <ControlBlock label="内容安全">
              <SegmentedControl<SafetyLevel>
                options={[
                  {label: '基础风控', value: 'high'},
                  {label: 'API 默认', value: 'low'},
                ]}
                value={settings.safetyLevel}
                onChange={value => updateSettings({safetyLevel: value})}
              />
            </ControlBlock>
            <Divider />
            <SwitchRow
              label="自动生成标题"
              description="首轮对话后由模型生成简短标题"
              value={settings.autoTitle}
              onValueChange={value => updateSettings({autoTitle: value})}
            />
          </Section>

          <Section
            title="用户信息"
            footer="随每条消息以 latest_reminder 发送，帮助模型结合日期、语言与所在地回答。"
          >
            <ControlBlock label="语言">
              <SegmentedControl<'中文' | 'English'>
                options={[
                  {label: '中文', value: '中文'},
                  {label: 'English', value: 'English'},
                ]}
                value={settings.language}
                onChange={value => updateSettings({language: value})}
              />
            </ControlBlock>
            <Divider />
            <SettingsTextField
              label="所在地"
              value={settings.location}
              placeholder="例如：上海（可留空）"
              onCommit={value => saveTextSetting('location', value)}
              submitOnly
              description={
                web
                  ? '按回车保存。可以包含逗号，如“中国, 上海”。'
                  : '按键盘上的「完成」保存。可以包含逗号，如“中国, 上海”。'
              }
            />
          </Section>

          <Section
            title="附加提示词"
            footer="内置系统提示词始终随请求发送；这里的内容会追加在它后面，适合补充风格、领域或回答格式要求。"
          >
            <SettingsTextField
              label="附加内容"
              value={settings.systemPrompt}
              multiline
              placeholder="例如：回答时先给结论，再展开说明。"
              onCommit={value => saveTextSetting('systemPrompt', value)}
              submitOnly
              description={
                web
                  ? '按回车保存，Shift + 回车换行。'
                  : '按键盘上的「完成」保存，点「换行」插入新行。'
              }
            />
          </Section>

          <Section title="外观">
            <ControlBlock label="主题">
              <SegmentedControl<ThemeMode>
                options={[
                  {label: '跟随系统', value: 'system'},
                  {label: '浅色', value: 'light'},
                  {label: '深色', value: 'dark'},
                ]}
                value={settings.themeMode}
                onChange={value => updateSettings({themeMode: value})}
              />
            </ControlBlock>
          </Section>

          <Section title="数据">
            <ActionRow
              label={`清空全部对话（${conversationCount}）`}
              onPress={confirmClearAll}
              destructive
            />
            <Divider />
            <ActionRow label="恢复默认设置" onPress={confirmReset} />
          </Section>

          <Section title="关于">
            <SettingRow label="版本" value={APP_VERSION} />
            <Divider />
            <ActionRow label="DeepSeek Chatbot 构建指南" onPress={openDocs} />
            <Divider />
            <SettingRow
              label="数据存储"
              description="对话事件与设置均保存在本机"
            />
          </Section>
        </ContentColumn>
      </ScrollView>
    </Screen>
  );
}

/** 标签 + 控件的组合块（分段控件、预设等）。 */
function ControlBlock({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.md,
        gap: theme.spacing.sm,
      }}
    >
      <AppText variant="label">{label}</AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  keyStatus: {
    flex: 1,
  },
});
