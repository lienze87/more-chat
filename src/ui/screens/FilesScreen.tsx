import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {describeError} from '../../adapters/api/errors';
import {
  APP_ROOT,
  FILE_BROWSER_LIMITS,
  READING,
  SKILLS_ROOT,
  WORKSPACE_ROOT,
} from '../../config/appConfig';
import {createWorkspacePort} from '../../features/extensions/workspacePort';
import {
  browseDirectory,
  parentDirectory,
  searchAppFiles,
  type BrowseResult,
  type BrowserEntry,
} from '../../features/files/workspaceBrowser';
import {
  groupSearchResults,
  searchGroupLabel,
} from '../../features/files/searchResults';
import type {RootStackParamList} from '../navigation/types';
import {formatFileSize, formatModifiedTime} from '../../utils/fileMeta';
import type {PreviewKind} from '../../features/files/fileKinds';
import {useWorkspaceFileActions} from '../hooks/useWorkspaceFileActions';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import {AppText} from '../primitives/AppText';
import {EmptyState} from '../primitives/EmptyState';
import {Icon, type IconName} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {webPointer} from '../primitives/interaction';
import {InlineNotice} from '../primitives/InlineNotice';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Files'>;

const EMPTY_RESULT: BrowseResult = {entries: [], total: 0, truncated: false};

/** 文件页的两种视图：搜索叠加在浏览之上，`from` 记住进入搜索前的目录。 */
type FilesView =
  | {kind: 'browse'; path: string}
  | {kind: 'search'; query: string; debounced: string; from: string};

/** 目录名：根目录用固定名称，其余取路径最后一段。 */
function directoryLabel(path: string): string {
  if (path === APP_ROOT) return '文件';
  if (path === WORKSPACE_ROOT) return '工作区';
  if (path === SKILLS_ROOT) return '技能';
  return path.slice(path.lastIndexOf('/') + 1);
}

/** 文件页：目录浏览与文件名搜索共用同一套列表和操作。 */
export function FilesScreen({navigation}: Props) {
  const theme = useTheme();
  const {colors, iconSize, radius, spacing} = theme;
  const {bottom} = useSafeAreaInsets();
  const [view, setView] = useState<FilesView>({
    kind: 'browse',
    path: APP_ROOT,
  });
  const searchInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const workspace = useMemo(() => createWorkspacePort(), []);

  const searching = view.kind === 'search';
  const query = view.kind === 'search' ? view.query : '';
  const debounced = view.kind === 'search' ? view.debounced : '';
  const browsePath = view.kind === 'browse' ? view.path : null;
  // 输入了内容才算在搜索；空关键词既不请求也不显示「没有找到文件」。
  const idle = searching && view.query.trim() === '';

  // 只改搜索视图自己的 debounced：击键不改变 load 的身份，不会每次输入都发请求。
  useEffect(() => {
    if (!searching) return;
    const needle = query.trim();
    const timer = setTimeout(() => {
      setView(current =>
        current.kind === 'search' && current.debounced !== needle
          ? {...current, debounced: needle}
          : current,
      );
    }, FILE_BROWSER_LIMITS.searchDebounceMs);
    return () => clearTimeout(timer);
  }, [query, searching]);

  const load = useCallback(async () => {
    if (browsePath !== null) {
      const result = await browseDirectory(workspace, browsePath);
      if (browsePath !== APP_ROOT) return result;
      const library: BrowserEntry = {
        type: 'directory',
        name: READING.libraryRoot,
        path: READING.libraryRoot,
      };
      return {
        ...result,
        entries: [library, ...result.entries],
        total: result.total + 1,
      };
    }
    return debounced
      ? searchAppFiles(workspace, debounced)
      : Promise.resolve(EMPTY_RESULT);
  }, [browsePath, debounced, workspace]);
  const {result, lastValue, refreshing, reload} = useWorkspaceQuery(load);

  // 浏览只认本次结果；搜索换关键词时保留上一批结果，避免每敲一个字列表就闪空。
  const shown = idle
    ? undefined
    : result.status === 'ready'
      ? result.value
      : result.status === 'loading' && searching && debounced
        ? lastValue
        : undefined;
  const pending =
    searching &&
    view.query.trim() !== '' &&
    (view.query.trim() !== view.debounced || result.status === 'loading');

  const leaveSearch = useCallback(() => {
    Keyboard.dismiss();
    setView(current =>
      current.kind === 'search'
        ? {kind: 'browse', path: current.from}
        : current,
    );
  }, []);

  const openSearch = useCallback(() => {
    setView(current =>
      current.kind === 'browse'
        ? {kind: 'search', query: '', debounced: '', from: current.path}
        : current,
    );
  }, []);

  /** 页面内的可退出层级：搜索 → 上级目录 → 交给系统返回。头部返回键与 Android 返回键共用。 */
  const handleBack = useCallback((): boolean => {
    if (view.kind === 'search') {
      leaveSearch();
      return true;
    }
    if (view.path !== APP_ROOT) {
      setView({kind: 'browse', path: parentDirectory(view.path)});
      return true;
    }
    return false;
  }, [leaveSearch, view]);

  const goBack = useCallback(() => {
    if (!handleBack()) navigation.goBack();
  }, [handleBack, navigation]);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => handleBack(),
      );
      return () => subscription.remove();
    }, [handleBack]),
  );

  const openEntry = useCallback(
    (entry: BrowserEntry) => {
      if (entry.path === READING.libraryRoot) {
        navigation.navigate('Library');
        return;
      }
      if (entry.type === 'directory') {
        setView({kind: 'browse', path: entry.path});
        return;
      }
      navigation.navigate('FilePreview', {path: entry.path});
    },
    [navigation],
  );
  const {busy, notice, openMore} = useWorkspaceFileActions({workspace, reload});

  const title = view.kind === 'search' ? '搜索' : directoryLabel(view.path);

  const sections = useMemo(
    () =>
      view.kind === 'search'
        ? groupSearchResults(shown?.entries ?? []).map(group => ({
            key: group.directory ? `dir:${group.directory}` : 'root',
            directory: group.directory,
            data: group.entries,
          }))
        : [{key: 'browse', directory: '', data: shown?.entries ?? []}],
    [shown, view.kind],
  );

  const empty = (() => {
    if (idle) {
      return (
        <EmptyState
          fill
          artwork={<Icon name="search" size={iconSize.hero} tone="secondary" />}
          title="搜索文件"
          description={`按名称与路径查找 ${WORKSPACE_ROOT}/ 和 ${SKILLS_ROOT}/ 下的文件。`}
        />
      );
    }
    if (view.kind === 'browse') {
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
        const missingDirectory =
          view.path !== WORKSPACE_ROOT &&
          result.error instanceof Error &&
          result.error.message.startsWith('目录不存在');
        return (
          <EmptyState
            title={missingDirectory ? '文件夹已不存在' : '无法加载文件'}
            description={
              missingDirectory
                ? '它可能已被删除。'
                : describeError(result.error)
            }
            action={
              missingDirectory
                ? {label: '返回上一层', onPress: goBack}
                : {label: '重试', onPress: reload}
            }
          />
        );
      }
      return (
        <EmptyState
          fill
          artwork={<Icon name="folder" size={iconSize.hero} tone="secondary" />}
          {...(view.path === WORKSPACE_ROOT
            ? {title: '还没有文件', description: '请助手在聊天中保存文件。'}
            : view.path === SKILLS_ROOT
              ? {
                  title: '还没有 Skill',
                  description:
                    '让助手创建 skills/<名称>/SKILL.md，格式合法的 Skill 会自动出现在这里。',
                }
              : {
                  title: '此文件夹为空',
                  description: '返回上一层，或让助手在这里创建文件。',
                })}
        />
      );
    }
    if (pending) return undefined;
    return (
      <EmptyState
        artwork={<Icon name="search" size={iconSize.hero} tone="secondary" />}
        title="没有找到文件"
        description={`试试其他关键词，或检查“${debounced}”的拼写。`}
      />
    );
  })();

  const footer = (() => {
    if (!shown?.truncated) return undefined;
    return (
      <AppText
        variant="footnote"
        tone="tertiary"
        align="center"
        style={{padding: spacing.lg}}
      >
        {searching
          ? `仅显示前 ${FILE_BROWSER_LIMITS.maxSearchResults} 个结果，请输入更精确的关键词。`
          : `仅显示前 ${FILE_BROWSER_LIMITS.maxEntries} 项，请用搜索缩小范围。`}
      </AppText>
    );
  })();

  return (
    <Screen>
      <PageHeader
        title={title}
        onBack={goBack}
        trailing={
          view.kind === 'search' ? (
            <IconButton
              name="close"
              accessibilityLabel="关闭搜索"
              testID="files-search-close"
              onPress={leaveSearch}
            />
          ) : (
            <IconButton
              name="search"
              accessibilityLabel="搜索文件"
              testID="files-search-open"
              onPress={openSearch}
            />
          )
        }
      />
      <ContentColumn style={styles.content}>
        {view.kind === 'search' ? (
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: colors.surfaceMuted,
                borderRadius: radius.pill,
                paddingLeft: spacing.md,
                paddingRight: spacing.xxs,
                marginHorizontal: spacing.lg,
                marginTop: spacing.sm,
                gap: spacing.sm,
              },
            ]}
          >
            <Icon name="search" size={iconSize.md} tone="tertiary" />
            <TextInput
              ref={searchInput}
              value={view.query}
              onChangeText={next =>
                setView(current =>
                  current.kind === 'search'
                    ? {...current, query: next}
                    : current,
                )
              }
              placeholder="搜索文件名或文件夹名"
              placeholderTextColor={colors.textTertiary}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="搜索文件名或文件夹名"
              testID="files-search-input"
              style={[
                styles.input,
                {color: colors.text, fontSize: theme.typography.body.fontSize},
              ]}
            />
            {view.query ? (
              <IconButton
                name="close"
                size="sm"
                tone="tertiary"
                accessibilityLabel="清除搜索"
                testID="files-search-clear"
                onPress={() => {
                  setView(current =>
                    current.kind === 'search'
                      ? {...current, query: '', debounced: ''}
                      : current,
                  );
                  searchInput.current?.focus();
                }}
              />
            ) : null}
          </View>
        ) : (
          <View
            style={[
              styles.breadcrumbRow,
              {
                paddingRight: Platform.OS === 'web' ? spacing.xs : spacing.lg,
                paddingTop: spacing.xs,
              },
            ]}
          >
            <Breadcrumbs
              path={view.path}
              onNavigate={path => setView({kind: 'browse', path})}
            />
            {result.status === 'ready' && result.value.total > 0 ? (
              <AppText
                variant="footnote"
                tone="tertiary"
                style={{paddingHorizontal: spacing.xs}}
              >
                {result.value.total} 项
              </AppText>
            ) : null}
            {Platform.OS === 'web' ? (
              <IconButton
                name="refresh"
                accessibilityLabel="刷新文件列表"
                disabled={refreshing}
                onPress={reload}
              />
            ) : null}
          </View>
        )}

        <InlineNotice message={notice} />

        {searching && !idle ? (
          <View
            style={[
              styles.statusRow,
              {
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.md,
                gap: spacing.sm,
              },
            ]}
          >
            <AppText variant="footnote" tone="tertiary" style={styles.flex}>
              {pending ? '正在搜索…' : shown ? `${shown.total} 个结果` : ''}
            </AppText>
            {pending ? (
              <ActivityIndicator
                size="small"
                color={colors.accent}
                accessibilityLabel="正在搜索"
              />
            ) : null}
            <AppText variant="caption" tone="tertiary">
              名称与路径
            </AppText>
          </View>
        ) : null}

        {searching && result.status === 'error' ? (
          <EmptyState
            title="搜索失败"
            description={describeError(result.error)}
            action={{label: '重试', onPress: reload}}
          />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={entry => entry.path}
            style={searching && pending ? {opacity: 0.55} : undefined}
            contentContainerStyle={{
              paddingBottom: bottom + spacing.lg,
              flexGrow: (shown?.entries.length ?? 0) === 0 ? 1 : 0,
            }}
            refreshControl={
              !searching ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={reload}
                  tintColor={colors.accent}
                  colors={[colors.accent]}
                  progressBackgroundColor={colors.surface}
                />
              ) : undefined
            }
            renderSectionHeader={({section}) =>
              searching && section.directory ? (
                <View
                  style={[
                    styles.sectionHeader,
                    {
                      backgroundColor: colors.background,
                      paddingHorizontal: spacing.lg,
                      paddingTop: spacing.md,
                      paddingBottom: spacing.xs,
                    },
                  ]}
                >
                  <AppText variant="overline" tone="tertiary">
                    {searchGroupLabel(section.directory)}
                  </AppText>
                </View>
              ) : null
            }
            ItemSeparatorComponent={FileSeparator}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            stickySectionHeadersEnabled={false}
            renderItem={({item}) => (
              <FileRow
                entry={item}
                disabled={busy}
                onPress={() => openEntry(item)}
                onMore={() => openMore(item)}
              />
            )}
          />
        )}
      </ContentColumn>
    </Screen>
  );
}

const KIND_LABELS: Record<PreviewKind, string> = {
  image: '图片',
  markdown: 'Markdown',
  html: 'HTML',
  json: 'JSON',
  yaml: 'YAML',
  text: '文本',
};

const KIND_ICONS: Record<PreviewKind, IconName> = {
  image: 'image',
  markdown: 'document',
  html: 'globe',
  json: 'document',
  yaml: 'document',
  text: 'document',
};

function FileSeparator() {
  const {colors, spacing, iconSize} = useTheme();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: colors.border,
        marginLeft: spacing.lg + iconSize.lg + spacing.md,
      }}
    />
  );
}

function FileRow({
  entry,
  disabled,
  onPress,
  onMore,
}: {
  entry: BrowserEntry;
  disabled: boolean;
  onPress: () => void;
  onMore: () => void;
}) {
  const {colors, spacing, iconSize, controlSize} = useTheme();
  const library = entry.path === READING.libraryRoot;
  const directory = entry.type === 'directory';
  const kind = entry.kind ?? 'text';
  const meta = [
    directory ? '文件夹' : KIND_LABELS[kind],
    entry.kind === 'html' ? '脚本' : undefined,
    formatFileSize(entry.size),
    formatModifiedTime(entry.mtime),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View
      style={[
        styles.fileRow,
        {backgroundColor: colors.surface, paddingRight: spacing.xs},
      ]}
    >
      <Pressable
        accessibilityRole="button"
        testID={library ? 'files-library' : undefined}
        accessibilityLabel={
          library
            ? '阅读资料库'
            : `${directory ? '文件夹' : '文件'} ${entry.name}`
        }
        accessibilityState={{disabled}}
        disabled={disabled}
        onPress={onPress}
        style={({pressed}) => [
          styles.fileMain,
          webPointer,
          {
            gap: spacing.md,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
            opacity: disabled ? 0.5 : 1,
            minHeight: controlSize.touch,
          },
        ]}
      >
        <Icon
          name={library ? 'book' : directory ? 'folder' : KIND_ICONS[kind]}
          size={iconSize.lg}
          tone={directory ? 'accent' : 'secondary'}
        />
        <View style={{flex: 1, gap: spacing.xxs}}>
          <AppText numberOfLines={1} ellipsizeMode="middle">
            {entry.name}
          </AppText>
          <AppText variant="footnote" tone="tertiary" numberOfLines={1}>
            {library ? '阅读资料库' : meta}
          </AppText>
        </View>
      </Pressable>
      {library ? (
        <Icon
          name="chevronRight"
          tone="tertiary"
          style={{marginHorizontal: spacing.md}}
        />
      ) : (
        <IconButton
          name="more"
          size="sm"
          accessibilityLabel={`${entry.name} 的操作`}
          disabled={disabled}
          onPress={onMore}
        />
      )}
    </View>
  );
}

function Breadcrumbs({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate: (path: string) => void;
}) {
  const {spacing, iconSize, controlSize} = useTheme();
  const rootLabels: Record<string, string> = {
    [WORKSPACE_ROOT]: '工作区',
    [SKILLS_ROOT]: '技能',
  };
  const segments = path === APP_ROOT ? [] : path.split('/').filter(Boolean);
  const crumbs = [
    {label: '文件', path: APP_ROOT},
    ...segments.map((name, index) => ({
      label: index === 0 ? (rootLabels[name] ?? name) : name,
      path: segments.slice(0, index + 1).join('/'),
    })),
  ];
  return (
    <View style={styles.flex}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          gap: spacing.xs,
        }}
      >
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <React.Fragment key={crumb.path}>
              {index > 0 ? (
                <Icon name="chevronRight" size={iconSize.sm} tone="tertiary" />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  current ? `当前文件夹 ${crumb.label}` : `返回 ${crumb.label}`
                }
                accessibilityState={{disabled: current}}
                disabled={current}
                onPress={() => onNavigate(crumb.path)}
                style={({pressed}) => [
                  styles.crumb,
                  webPointer,
                  {
                    minWidth: controlSize.touch,
                    minHeight: controlSize.touch,
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  tone={current ? 'primary' : 'secondary'}
                  style={{fontWeight: current ? '600' : '500'}}
                >
                  {crumb.label}
                </AppText>
              </Pressable>
            </React.Fragment>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {flex: 1},
  crumb: {alignItems: 'center', justifyContent: 'center'},
  fileRow: {flexDirection: 'row', alignItems: 'center'},
  fileMain: {flex: 1, flexDirection: 'row', alignItems: 'center'},
  flex: {flex: 1},
  breadcrumbRow: {flexDirection: 'row', alignItems: 'center'},
  searchBar: {flexDirection: 'row', alignItems: 'center', minHeight: 48},
  input: {flex: 1, paddingVertical: 0},
  statusRow: {flexDirection: 'row', alignItems: 'center'},
  sectionHeader: {width: '100%'},
});
