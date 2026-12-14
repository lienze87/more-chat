import React, {useCallback, useEffect, useMemo, useState} from 'react';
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
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {describeError} from '../../adapters/api/errors';
import {
  APP_ROOT,
  FILE_BROWSER_LIMITS,
  LIBRARY_ROOT,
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
  browseLibrary,
  libraryDirectory,
  searchPapers,
  type PaperBrowserEntry,
} from '../../features/files/libraryBrowser';
import {
  groupSearchResults,
  searchGroupLabel,
} from '../../features/files/searchResults';
import {paper as importPaper} from '../../features/reading/library';
import type {RootStackParamList} from '../navigation/types';
import {useWorkspaceFileActions} from '../hooks/useWorkspaceFileActions';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import {FileRow} from '../components/files/FileRow';
import {PaperRow} from '../components/files/PaperRow';
import {promptPaper} from '../components/files/promptPaper';
import {directoryLabel} from '../components/files/roots';
import {AppText} from '../primitives/AppText';
import {EmptyState} from '../primitives/EmptyState';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {webPointer} from '../primitives/interaction';
import {InlineNotice} from '../primitives/InlineNotice';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {SearchField} from '../primitives/SearchField';
import {showAlert} from '../primitives/dialogStore';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Files'>;

type FilesRow = BrowserEntry | PaperBrowserEntry;

interface FilesResult extends Omit<BrowseResult, 'entries'> {
  entries: FilesRow[];
  /** 资料库中无法读取的论文数量。 */
  unavailable?: number;
  /** 当前对话有最近阅读的论文。 */
  recent?: boolean;
}

const EMPTY_RESULT: FilesResult = {entries: [], total: 0, truncated: false};

/** 文件页的两种视图：搜索叠加在浏览之上，`from` 记住进入搜索前的目录。 */
type FilesView =
  | {kind: 'browse'; path: string}
  | {kind: 'search'; query: string; debounced: string; from: string};

type FilesSection = {
  key: string;
  directory: string;
  title?: string;
  variant?: 'group' | 'list';
  testID?: string;
  data: FilesRow[];
};

/** 文件页：目录浏览与统一搜索共用同一套列表和操作。 */
export function FilesScreen({navigation, route}: Props) {
  const {colors, iconSize, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [view, setView] = useState<FilesView>({
    kind: 'browse',
    path: route.params?.path ?? APP_ROOT,
  });
  const [importing, setImporting] = useState(false);

  const workspace = useMemo(() => createWorkspacePort(), []);
  const conversationId = route.params?.conversationId;

  const searching = view.kind === 'search';
  const query = view.kind === 'search' ? view.query : '';
  const debounced = view.kind === 'search' ? view.debounced : '';
  const browsePath = view.kind === 'browse' ? view.path : null;
  const libraryView = browsePath === LIBRARY_ROOT;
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

  const load = useCallback(async (): Promise<FilesResult> => {
    if (browsePath === LIBRARY_ROOT) {
      const library = await browseLibrary(conversationId);
      return {
        ...library,
        total: library.entries.length,
        truncated: false,
      };
    }
    if (browsePath !== null) {
      const result = await browseDirectory(workspace, browsePath);
      if (browsePath !== APP_ROOT) return result;
      return {
        ...result,
        entries: [...result.entries, libraryDirectory],
        total: result.total + 1,
      };
    }
    if (!debounced) return EMPTY_RESULT;
    const [files, papers] = await Promise.all([
      searchAppFiles(workspace, debounced),
      searchPapers(debounced),
    ]);
    const entries: FilesRow[] = [...files.entries, ...papers.entries];
    const total = files.total + papers.total;
    const capped = entries.slice(0, FILE_BROWSER_LIMITS.maxSearchResults);
    return {entries: capped, total, truncated: capped.length < total};
  }, [browsePath, conversationId, debounced, workspace]);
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

  const read = useCallback(
    (revision: string) => {
      Keyboard.dismiss();
      navigation.push('FilePreview', {revision});
    },
    [navigation],
  );

  /** 导入成功后直接打开阅读器；页面已离开时只保留缓存。 */
  const add = useCallback(() => {
    Keyboard.dismiss();
    promptPaper(async input => {
      setImporting(true);
      try {
        const doc = await importPaper(input);
        if (navigation.isFocused()) read(doc.revision);
      } catch (error) {
        if (navigation.isFocused()) showAlert('导入失败', describeError(error));
      } finally {
        setImporting(false);
      }
    });
  }, [navigation, read]);

  const openEntry = useCallback(
    (entry: FilesRow) => {
      if (entry.type === 'paper') {
        read(entry.paper.revision);
        return;
      }
      if (entry.type === 'directory') {
        setView({kind: 'browse', path: entry.path});
        return;
      }
      navigation.navigate('FilePreview', {path: entry.path});
    },
    [navigation, read],
  );
  const {busy, notice, openMore} = useWorkspaceFileActions({workspace, reload});

  const title = view.kind === 'search' ? '搜索' : directoryLabel(view.path);

  const sections = useMemo<FilesSection[]>(() => {
    if (view.kind === 'search') {
      return groupSearchResults(shown?.entries ?? []).map(group => ({
        key: group.directory ? `dir:${group.directory}` : 'root',
        directory: group.directory,
        title: group.directory ? searchGroupLabel(group.directory) : undefined,
        variant: 'group' as const,
        data: group.entries,
      }));
    }
    const entries = shown?.entries ?? [];
    if (libraryView && shown?.recent && entries.length > 1) {
      return [
        {
          key: 'recent',
          directory: '',
          title: '最近阅读',
          variant: 'list',
          testID: 'library-recent',
          data: entries.slice(0, 1),
        },
        {
          key: 'others',
          directory: '',
          title: '其他论文',
          variant: 'list',
          data: entries.slice(1),
        },
      ];
    }
    return entries.length
      ? [{key: 'browse', directory: '', data: entries}]
      : [];
  }, [shown, view.kind, libraryView]);

  const empty = (() => {
    if (idle) {
      return (
        <EmptyState
          fill
          artwork={<Icon name="search" size={iconSize.hero} tone="secondary" />}
          title="搜索文件"
          description="按文件名、技能名或论文名查找文件管理中的内容。"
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
      if (view.path === LIBRARY_ROOT) {
        return (
          <EmptyState
            fill
            artwork={<Icon name="book" size={iconSize.hero} tone="secondary" />}
            title={shown?.unavailable ? '没有可用的论文' : '还没有缓存论文'}
            description="导入 arXiv 论文后，可以在这里离线续读。"
            action={{label: '导入论文', onPress: add}}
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
            <>
              {libraryView ? (
                <IconButton
                  name="plus"
                  accessibilityLabel="导入 arXiv 论文"
                  testID="library-import"
                  onPress={add}
                  disabled={importing}
                />
              ) : null}
              {libraryView ? null : (
                <IconButton
                  name="search"
                  accessibilityLabel="搜索文件和论文"
                  testID="files-search-open"
                  onPress={openSearch}
                />
              )}
            </>
          )
        }
      />
      <ContentColumn style={styles.content}>
        {view.kind === 'search' ? (
          <View style={{marginHorizontal: spacing.lg, marginTop: spacing.lg}}>
            <SearchField
              value={view.query}
              onChangeText={next =>
                setView(current =>
                  current.kind === 'search'
                    ? {...current, query: next}
                    : current,
                )
              }
              onClear={() =>
                setView(current =>
                  current.kind === 'search'
                    ? {...current, query: '', debounced: ''}
                    : current,
                )
              }
              placeholder="搜索文件名、技能名或论文名"
              autoFocus
              testID="files-search-input"
              clearTestID="files-search-clear"
            />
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
            {view.path === APP_ROOT ? (
              <AppText
                variant="label"
                tone="secondary"
                style={{flex: 1, padding: spacing.lg}}
              >
                位置
              </AppText>
            ) : (
              <Breadcrumbs
                path={view.path}
                onNavigate={path => setView({kind: 'browse', path})}
              />
            )}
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

        {importing ? (
          <View style={{alignItems: 'center', paddingVertical: spacing.md}}>
            <ActivityIndicator
              color={colors.accent}
              accessibilityLabel="正在导入论文"
            />
          </View>
        ) : null}

        {libraryView && shown?.unavailable ? (
          <AppText
            tone="warning"
            variant="footnote"
            style={{paddingHorizontal: spacing.lg, paddingTop: spacing.md}}
          >
            {shown.unavailable} 篇论文的缓存无法读取，请重新导入。
          </AppText>
        ) : null}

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
              文件名 · 技能名 · 论文名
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
            renderSectionHeader={({section}) => {
              if (!section.title) return null;
              const group = section.variant === 'group';
              return (
                <View
                  testID={section.testID}
                  style={[
                    styles.sectionHeader,
                    {
                      backgroundColor: group
                        ? colors.background
                        : colors.surface,
                      paddingHorizontal: spacing.lg,
                      paddingTop: group ? spacing.md : spacing.lg,
                      paddingBottom: group ? spacing.xs : undefined,
                    },
                  ]}
                >
                  <AppText
                    variant={group ? 'overline' : 'label'}
                    tone={group ? 'tertiary' : 'secondary'}
                  >
                    {section.title}
                  </AppText>
                </View>
              );
            }}
            ItemSeparatorComponent={FileSeparator}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            stickySectionHeadersEnabled={false}
            renderItem={({item}) =>
              item.type === 'paper' ? (
                <PaperRow
                  entry={item}
                  disabled={busy}
                  onPress={() => read(item.paper.revision)}
                />
              ) : (
                <FileRow
                  entry={item}
                  disabled={busy}
                  onPress={() => openEntry(item)}
                  onMore={() => openMore(item)}
                />
              )
            }
          />
        )}
      </ContentColumn>
    </Screen>
  );
}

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

function Breadcrumbs({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate: (path: string) => void;
}) {
  const {spacing, iconSize, controlSize} = useTheme();
  const segments = path === APP_ROOT ? [] : path.split('/').filter(Boolean);
  const crumbs = [
    {label: '文件', path: APP_ROOT},
    ...segments.map((name, index) => ({
      label: index === 0 ? directoryLabel(name) : name,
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
  flex: {flex: 1},
  breadcrumbRow: {flexDirection: 'row', alignItems: 'center'},

  statusRow: {flexDirection: 'row', alignItems: 'center'},
  sectionHeader: {width: '100%'},
});
