import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {describeError} from '../../adapters/api/errors';
import {FILE_BROWSER_LIMITS} from '../../config/appConfig';
import {createWorkspacePort} from '../../features/extensions/workspacePort';
import {
  groupSearchResults,
  searchGroupLabel,
} from '../../features/files/searchResults';
import {
  searchWorkspace,
  type BrowseResult,
  type BrowserEntry,
} from '../../features/files/workspaceBrowser';
import type {RootStackParamList} from '../navigation/types';
import {FileListRow} from '../components/FileListRow';
import {useWorkspaceFileActions} from '../hooks/useWorkspaceFileActions';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import {AppText} from '../primitives/AppText';
import {Divider} from '../primitives/Divider';
import {EmptyState} from '../primitives/EmptyState';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {ContentColumn, Screen} from '../primitives/Screen';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'FileSearch'>;

const EMPTY_RESULT: BrowseResult = {entries: [], total: 0, truncated: false};

export function FileSearchScreen({navigation}: Props) {
  const theme = useTheme();
  const {colors, iconSize, radius, spacing} = theme;
  const {bottom} = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [notice, setNotice] = useState<string>();
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const workspace = useMemo(() => createWorkspacePort(), []);

  useEffect(() => {
    const timer = setTimeout(
      () => setDebounced(query.trim()),
      FILE_BROWSER_LIMITS.searchDebounceMs,
    );
    return () => clearTimeout(timer);
  }, [query]);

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

  const load = useCallback(() => {
    const needle = debounced.trim();
    return needle
      ? searchWorkspace(workspace, needle)
      : Promise.resolve(EMPTY_RESULT);
  }, [debounced, workspace]);
  const {result, lastValue, reload} = useWorkspaceQuery(load);

  // 输入新关键词时保留上一批结果，避免每敲一个字列表就闪空。
  const shown =
    result.status === 'ready'
      ? result.value
      : result.status === 'loading'
        ? lastValue
        : undefined;

  const searchActive = query.trim().length > 0;
  const pending =
    searchActive && (query.trim() !== debounced || result.status === 'loading');

  const openEntry = useCallback(
    (entry: BrowserEntry) => {
      navigation.navigate('FilePreview', {path: entry.path});
    },
    [navigation],
  );
  const {busy, openMore} = useWorkspaceFileActions({
    workspace,
    reload,
    openEntry,
    notify,
  });

  const sections = useMemo(
    () =>
      groupSearchResults(shown?.entries ?? []).map(group => ({
        key: group.directory ? `dir:${group.directory}` : 'root',
        directory: group.directory,
        data: group.entries,
      })),
    [shown],
  );

  const empty = pending ? (
    <View style={styles.empty}>
      <ActivityIndicator color={colors.accent} accessibilityLabel="正在搜索" />
    </View>
  ) : (
    <EmptyState
      artwork={<Icon name="search" size={iconSize.xl} tone="accent" />}
      title="没有找到文件"
      description={`没有找到匹配“${debounced}”的文件。换个关键词，或检查文件名。`}
    />
  );

  return (
    <Screen>
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingHorizontal: spacing.xs,
            paddingVertical: spacing.xs,
            gap: spacing.xs,
          },
        ]}
      >
        <IconButton
          name="back"
          accessibilityLabel="返回"
          tone="primary"
          onPress={() => navigation.goBack()}
        />
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: colors.surfaceMuted,
              borderRadius: radius.pill,
              paddingLeft: spacing.md,
              paddingRight: spacing.xxs,
              gap: spacing.sm,
            },
          ]}
        >
          <Icon name="search" size={iconSize.md} tone="tertiary" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索文件名"
            placeholderTextColor={colors.textTertiary}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            accessibilityLabel="搜索文件名"
            style={[
              styles.input,
              {
                color: colors.text,
                fontSize: theme.typography.body.fontSize,
              },
            ]}
          />
          {query ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清除搜索"
              hitSlop={6}
              onPress={() => setQuery('')}
              style={({pressed}) => [
                styles.clear,
                {opacity: pressed ? 0.6 : 1},
              ]}
            >
              <Icon name="close" size={iconSize.sm} tone="tertiary" />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ContentColumn style={styles.content}>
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

        {searchActive ? (
          <>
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

            {result.status === 'error' ? (
              <EmptyState
                title="搜索失败"
                description={describeError(result.error)}
                action={{label: '重试', onPress: reload}}
              />
            ) : shown ? (
              <SectionList
                sections={sections}
                style={{opacity: pending ? 0.55 : 1}}
                keyExtractor={entry => entry.path}
                renderSectionHeader={({section}) => (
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
                )}
                ItemSeparatorComponent={SearchSeparator}
                ListEmptyComponent={empty}
                ListFooterComponent={
                  shown.truncated ? (
                    <AppText
                      variant="footnote"
                      tone="tertiary"
                      align="center"
                      style={{padding: spacing.lg}}
                    >
                      {`仅显示前 ${FILE_BROWSER_LIMITS.maxSearchResults} 个结果，请输入更精确的关键词。`}
                    </AppText>
                  ) : undefined
                }
                contentContainerStyle={{
                  paddingBottom: bottom + spacing.lg,
                }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                stickySectionHeadersEnabled={false}
                renderItem={({item}) => (
                  <FileListRow
                    entry={item}
                    disabled={busy}
                    onPress={() => openEntry(item)}
                    onMore={() => openMore(item)}
                  />
                )}
              />
            ) : (
              <View style={styles.empty}>
                <ActivityIndicator
                  color={colors.accent}
                  accessibilityLabel="正在搜索"
                />
              </View>
            )}
          </>
        ) : (
          <ScrollView
            contentContainerStyle={{padding: spacing.xl, gap: spacing.lg}}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View
              style={{
                alignItems: 'center',
                gap: spacing.sm,
                paddingTop: spacing.xxl,
              }}
            >
              <Icon name="search" size={iconSize.xl} tone="accent" />
              <AppText variant="headline" align="center">
                搜索工作区
              </AppText>
              <AppText
                variant="body"
                tone="secondary"
                align="center"
                style={styles.hint}
              >
                输入文件名的一部分，找到 Markdown、JSON、YAML、HTML 和文本文件。
              </AppText>
            </View>
            <SearchHint
              icon="search"
              title="按名称匹配"
              description="不区分大小写，文件名或所在文件夹的名称都可以匹配。"
            />
            <SearchHint
              icon="folder"
              title="覆盖子文件夹"
              description="结果按所在文件夹分组，点击即可打开。"
            />
            <SearchHint
              icon="document"
              title="不扫描内容"
              description="只搜索名称和路径，不读取文件正文，结果更快。"
            />
          </ScrollView>
        )}
      </ContentColumn>
    </Screen>
  );
}

function SearchHint({
  icon,
  title,
  description,
}: {
  icon: 'search' | 'folder' | 'document';
  title: string;
  description: string;
}) {
  const theme = useTheme();
  const {colors, radius, spacing} = theme;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.md,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: radius.lg,
        padding: spacing.lg,
      }}
    >
      <Icon name={icon} size={theme.iconSize.lg} tone="accent" />
      <View style={{flex: 1, gap: spacing.xxs}}>
        <AppText variant="label">{title}</AppText>
        <AppText variant="footnote" tone="secondary">
          {description}
        </AppText>
      </View>
    </View>
  );
}

function SearchSeparator() {
  const {spacing, iconSize} = useTheme();
  return <Divider inset={spacing.lg + iconSize.xl + spacing.md} />;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBar: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    paddingVertical: 0,
  },
  clear: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionHeader: {
    width: '100%',
  },
  empty: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  hint: {
    maxWidth: 320,
  },
});
