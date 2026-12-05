import React, {useCallback, useState} from 'react';
import {ActivityIndicator, Platform, StyleSheet, View} from 'react-native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {describeError} from '../../adapters/api/errors';
import {exportFile} from '../../adapters/files/exportFile';
import {copyText} from '../../adapters/platform/clipboard';
import {readAppFile} from '../../features/extensions/appFiles';
import {
  skillPathParts,
  toLocalFilePath,
} from '../../features/extensions/filePaths';
import {
  isSkillManifestPath,
  parseSkillManifest,
} from '../../features/extensions/skillFile';
import {
  mimeTypeForKind,
  previewKind,
  supportsTextMode,
  type PreviewKind,
} from '../../features/files/fileKinds';
import type {RootStackParamList} from '../navigation/types';
import {CodeBlock} from '../components/preview/CodeBlock';
import {HtmlPreview} from '../components/preview/HtmlPreview';
import {ImagePreview} from '../components/preview/ImagePreview';
import {JsonPreview} from '../components/preview/JsonPreview';
import {MarkdownPreview} from '../components/preview/MarkdownPreview';
import {PreviewModeToggle} from '../components/preview/PreviewModeToggle';
import {TextPreview} from '../components/preview/TextPreview';
import {YamlPreview} from '../components/preview/YamlPreview';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import {AppText} from '../primitives/AppText';
import {ActionSheet, type ActionSheetAction} from '../primitives/ActionSheet';
import {EmptyState} from '../primitives/EmptyState';
import {IconButton} from '../primitives/IconButton';
import {showAlert} from '../primitives/dialogStore';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'FilePreview'>;

interface SkillStatus {
  valid: boolean;
  message: string;
}

interface PreviewPayload {
  content: string;
  kind: PreviewKind;
  mime: string;
  /** 打开的是 SKILL.md 时附带格式校验结果。 */
  skill?: SkillStatus;
}

function inspectSkillManifest(
  target: string,
  content: string,
): SkillStatus | undefined {
  const skill = skillPathParts(target);
  if (!skill || !isSkillManifestPath(target)) {
    return undefined;
  }
  try {
    const manifest = parseSkillManifest(content, skill.name);
    return {valid: true, message: manifest.enabled ? '已启用' : '已停用'};
  } catch (error) {
    return {
      valid: false,
      message: error instanceof Error ? error.message : '格式无效。',
    };
  }
}

const exportLabel = Platform.OS === 'web' ? '下载文件' : '分享文件';

export function FilePreviewScreen({navigation, route}: Props) {
  const {path} = route.params;
  const name = path.slice(path.lastIndexOf('/') + 1);
  const {colors, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [exporting, setExporting] = useState(false);
  const [textMode, setTextMode] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const load = useCallback(async () => {
    const target = toLocalFilePath(path);
    if (!target) {
      return undefined;
    }
    const content = await readAppFile(target);
    if (content === undefined) {
      return undefined;
    }
    const kind = previewKind(target);
    return {
      content,
      kind,
      mime: mimeTypeForKind(kind, target),
      skill: inspectSkillManifest(target, content),
    } satisfies PreviewPayload;
  }, [path]);

  const {result: preview, reload} = useWorkspaceQuery(load);
  const payload = preview.status === 'ready' ? preview.value : undefined;

  const shareFile = async () => {
    if (!payload || exporting) {
      return;
    }
    setExporting(true);
    try {
      await exportFile({
        name,
        content: payload.content,
        mime: payload.mime,
        encoding: payload.kind === 'image' ? 'base64' : 'utf8',
      });
    } catch (error) {
      showAlert(`${exportLabel}失败`, describeError(error));
    } finally {
      setExporting(false);
    }
  };

  const openFile = useCallback(
    (target: string) => {
      if (target !== path) {
        navigation.push('FilePreview', {path: target});
      }
    },
    [navigation, path],
  );

  const copyContent = () => {
    if (!payload) {
      return;
    }
    void copyText(payload.content).catch(error =>
      showAlert('复制失败', describeError(error)),
    );
  };

  const copyPath = () => {
    void copyText(path).catch(error =>
      showAlert('复制失败', describeError(error)),
    );
  };

  const actions: ActionSheetAction[] = [];
  if (payload) {
    actions.push({
      key: 'share',
      label: exportLabel,
      icon: Platform.OS === 'web' ? 'download' : 'share',
      onPress: () => {
        void shareFile();
      },
      disabled: exporting,
    });
    if (payload.kind !== 'image') {
      actions.push({
        key: 'copy-content',
        label: '复制内容',
        icon: 'copy',
        onPress: copyContent,
      });
    }
    actions.push({
      key: 'copy-path',
      label: '复制路径',
      icon: 'link',
      onPress: copyPath,
    });
    if (payload.kind === 'html' && !textMode) {
      actions.push({
        key: 'reload',
        label: '重新加载',
        icon: 'refresh',
        onPress: () => setReloadToken(value => value + 1),
      });
    }
  }

  const canToggle =
    payload !== undefined &&
    payload.content.length > 0 &&
    supportsTextMode(payload.kind);

  const renderEmpty = () => {
    if (preview.status === 'error') {
      return (
        <EmptyState
          title="无法打开文件"
          description={describeError(preview.error)}
          action={{label: '重试', onPress: reload}}
        />
      );
    }
    return (
      <EmptyState
        title={preview.status === 'ready' ? '文件已找不到' : '无法打开文件'}
        action={{label: '重试', onPress: reload}}
      />
    );
  };

  const renderContent = (data: PreviewPayload) => {
    switch (data.kind) {
      case 'image':
        return (
          <ImagePreview
            uri={`data:${data.mime};base64,${data.content}`}
            name={name}
          />
        );
      case 'markdown':
        return textMode ? (
          <TextPreview content={data.content} />
        ) : (
          <MarkdownPreview content={data.content} onOpenPath={openFile} />
        );
      case 'json':
        return textMode ? (
          <TextPreview content={data.content} />
        ) : (
          <JsonPreview content={data.content} />
        );
      case 'yaml':
        return (
          <YamlPreview
            content={data.content}
            mode={textMode ? 'source' : 'structure'}
          />
        );
      case 'text':
      case 'html':
      default:
        return <TextPreview content={data.content} />;
    }
  };

  const body = (() => {
    if (preview.status === 'loading') {
      return (
        <View style={styles.center}>
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="正在打开文件"
          />
        </View>
      );
    }
    if (!payload) {
      return <ContentColumn>{renderEmpty()}</ContentColumn>;
    }
    if (payload.content.length === 0) {
      return (
        <ContentColumn>
          <EmptyState title="此文件为空" />
        </ContentColumn>
      );
    }
    if (payload.kind === 'html') {
      return (
        <View style={styles.flex}>
          <View
            style={{
              backgroundColor: colors.surfaceMuted,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.xs,
            }}
          >
            <AppText variant="caption" tone="secondary">
              {textMode
                ? '文本模式：不执行脚本。'
                : 'HTML 会执行脚本并可能访问网络；预览无法访问应用数据，但同一预览站点的本地存储会在文件之间共享。'}
            </AppText>
          </View>
          {textMode ? (
            <CodeBlock content={payload.content} />
          ) : (
            <View
              style={{
                flex: 1,
                paddingBottom: bottom,
              }}
            >
              <HtmlPreview
                content={payload.content}
                onShowSource={() => setTextMode(true)}
                reloadToken={reloadToken}
              />
            </View>
          )}
        </View>
      );
    }
    // 文本类预览与旧版一致，限制在阅读列内；HTML 保留全宽。
    return (
      <ContentColumn style={styles.flex}>
        {renderContent(payload)}
      </ContentColumn>
    );
  })();

  return (
    <Screen>
      <PageHeader
        title={name}
        onBack={() => navigation.goBack()}
        trailing={
          <IconButton
            name="more"
            accessibilityLabel="文件操作"
            disabled={!payload}
            onPress={() => setSheetVisible(true)}
          />
        }
      />
      {payload?.skill ? (
        <View
          style={{
            backgroundColor: payload.skill.valid
              ? colors.surfaceMuted
              : colors.dangerSoft,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.xs,
          }}
        >
          <AppText
            variant="caption"
            tone={payload.skill.valid ? 'secondary' : 'danger'}
          >
            {payload.skill.valid
              ? `Skill · ${payload.skill.message}`
              : `Skill 格式无效：${payload.skill.message}`}
          </AppText>
        </View>
      ) : null}
      {body}
      {canToggle ? (
        <PreviewModeToggle textMode={textMode} onChange={setTextMode} />
      ) : null}
      <ActionSheet
        visible={sheetVisible}
        title="文件操作"
        description={path}
        actions={actions}
        onClose={() => setSheetVisible(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
