import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {describeError} from '../../adapters/api/errors';
import {
  APP_ROOT,
  FILE_BROWSER_LIMITS,
  SKILLS_ROOT,
  WORKSPACE_ROOT,
} from '../../config/appConfig';
import {useSkillsStore} from '../../features/extensions/skillsStore';
import {createWorkspacePort} from '../../features/extensions/workspacePort';
import {
  browseDirectory,
  parentDirectory,
  type BrowserEntry,
} from '../../features/files/workspaceBrowser';
import type {RootStackParamList} from '../navigation/types';
import {FileBreadcrumbs} from '../components/FileBreadcrumbs';
import {FileListRow} from '../components/FileListRow';
import {useWorkspaceFileActions} from '../hooks/useWorkspaceFileActions';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import {AppText} from '../primitives/AppText';
import {Divider} from '../primitives/Divider';
import {EmptyState} from '../primitives/EmptyState';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Files'>;

export function FilesScreen({navigation}: Props) {
  const {colors, iconSize, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [path, setPath] = useState(APP_ROOT);
  const [notice, setNotice] = useState<string>();
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const workspace = useMemo(
    () =>
      createWorkspacePort(() => useSkillsStore.getState().skills, {
        onSkillChanged: async () => {
          await useSkillsStore.getState().refresh();
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      if (noticeTimer.current) {
        clearTimeout(noticeTimer.current);
      }
    },
    [],
  );

  const notify = useCallback((message: string) => {
    if (noticeTimer.current) {
      clearTimeout(noticeTimer.current);
    }
    setNotice(message);
    noticeTimer.current = setTimeout(
      () => setNotice(undefined),
      FILE_BROWSER_LIMITS.noticeMs,
    );
  }, []);

  const load = useCallback(
    () => browseDirectory(workspace, path),
    [path, workspace],
  );
  const {result, refreshing, reload} = useWorkspaceQuery(load);

  const goTo = useCallback((next: string) => {
    setPath(next);
  }, []);

  const goUp = useCallback(() => {
    if (path !== APP_ROOT) {
      setPath(parentDirectory(path));
      return;
    }
    navigation.goBack();
  }, [navigation, path]);

  useFocusEffect(
    useCallback(() => {
      // BackHandler 只在 Android 生效；Web 端的 RNW 实现会打印不支持警告。
      if (Platform.OS !== 'android') {
        return;
      }
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          if (path !== APP_ROOT) {
            setPath(parentDirectory(path));
            return true;
          }
          return false;
        },
      );
      return () => subscription.remove();
    }, [path]),
  );

  const openEntry = useCallback(
    (entry: BrowserEntry) => {
      if (entry.type === 'directory') {
        goTo(entry.path);
        return;
      }
      navigation.navigate('FilePreview', {path: entry.path});
    },
    [goTo, navigation],
  );

  const {busy, openMore} = useWorkspaceFileActions({
    workspace,
    reload,
    openEntry,
    notify,
  });

  const openSearch = useCallback(() => {
    navigation.navigate('FileSearch');
  }, [navigation]);

  const currentName =
    path === APP_ROOT
      ? '文件'
      : path === WORKSPACE_ROOT
        ? '工作区'
        : path === SKILLS_ROOT
          ? '技能'
          : path.slice(path.lastIndexOf('/') + 1);

  const empty =
    path === APP_ROOT || path === WORKSPACE_ROOT ? (
      <EmptyState
        fill
        artwork={<Icon name="folder" size={iconSize.hero} tone="secondary" />}
        title="还没有文件"
        description="请助手在聊天中保存文件。"
      />
    ) : path === SKILLS_ROOT ? (
      <EmptyState
        fill
        artwork={<Icon name="folder" size={iconSize.hero} tone="secondary" />}
        title="还没有 Skill"
        description="让助手创建 skills/<名称>/SKILL.md，格式合法的 Skill 会自动出现在这里。"
      />
    ) : (
      <EmptyState
        fill
        artwork={<Icon name="folder" size={iconSize.hero} tone="secondary" />}
        title="此文件夹为空"
        description="返回上一层，或让助手在这里创建文件。"
      />
    );

  const body = (() => {
    if (result.status === 'loading') {
      return (
        <View style={{alignItems: 'center', paddingVertical: spacing.huge}}>
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="正在加载文件"
          />
        </View>
      );
    }
    if (result.status === 'error') {
      const message = describeError(result.error);
      // 目录是扁平路径前缀：删掉最后一个文件后，当前文件夹会直接消失。
      const missingDirectory =
        path !== WORKSPACE_ROOT &&
        result.error instanceof Error &&
        result.error.message.startsWith('目录不存在');
      return (
        <EmptyState
          title={missingDirectory ? '文件夹已不存在' : '无法加载文件'}
          description={missingDirectory ? '它可能已被删除。' : message}
          action={
            missingDirectory
              ? {label: '返回上一层', onPress: goUp}
              : {label: '重试', onPress: reload}
          }
        />
      );
    }
    return (
      <FlatList
        data={result.value.entries}
        keyExtractor={entry => entry.path}
        contentContainerStyle={{
          paddingBottom: bottom + spacing.lg,
          // 空列表时撑满剩余高度，让空状态垂直居中而不是贴顶。
          flexGrow: result.value.entries.length === 0 ? 1 : 0,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={reload}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
        ItemSeparatorComponent={FileSeparator}
        ListEmptyComponent={empty}
        ListFooterComponent={
          result.value.truncated ? (
            <AppText
              variant="footnote"
              tone="tertiary"
              align="center"
              style={{padding: spacing.lg}}
            >
              {`仅显示前 ${FILE_BROWSER_LIMITS.maxEntries} 项，请用搜索缩小范围。`}
            </AppText>
          ) : undefined
        }
        keyboardShouldPersistTaps="handled"
        renderItem={({item}) => (
          <FileListRow
            entry={item}
            disabled={busy}
            onPress={() => openEntry(item)}
            onMore={() => openMore(item)}
          />
        )}
      />
    );
  })();

  return (
    <Screen>
      <PageHeader
        title={currentName}
        onBack={goUp}
        trailing={
          <IconButton
            name="search"
            accessibilityLabel="搜索文件"
            onPress={openSearch}
          />
        }
      />
      <ContentColumn style={styles.content}>
        <View
          style={[
            styles.breadcrumbRow,
            {
              paddingRight: Platform.OS === 'web' ? spacing.xs : spacing.lg,
              paddingTop: spacing.xs,
            },
          ]}
        >
          <FileBreadcrumbs path={path} onNavigate={goTo} />
          {result.status === 'ready' && result.value.total > 0 ? (
            <AppText
              variant="footnote"
              tone="tertiary"
              style={{paddingHorizontal: spacing.xs}}
            >
              {result.value.total} 项
            </AppText>
          ) : null}
          {/* Web 的下拉刷新不可用，在目录导航旁提供等价入口。 */}
          {Platform.OS === 'web' ? (
            <IconButton
              name="refresh"
              accessibilityLabel="刷新文件列表"
              disabled={refreshing}
              onPress={reload}
            />
          ) : null}
        </View>
        {notice ? (
          <View
            style={{
              backgroundColor: colors.accentSoft,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.xs,
            }}
          >
            <AppText variant="footnote" tone="accent">
              {notice}
            </AppText>
          </View>
        ) : null}
        {body}
      </ContentColumn>
    </Screen>
  );
}

function FileSeparator() {
  const {spacing, iconSize} = useTheme();
  return <Divider inset={spacing.lg + iconSize.lg + spacing.md} />;
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
  },
  breadcrumbRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
