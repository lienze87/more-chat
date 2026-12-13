import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Platform,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {describeError} from '../../adapters/api/errors';
import {listPapers, paper, recentPaper} from '../../features/reading/library';
import {formatFileSize} from '../../utils/fileMeta';
import {promptPaper} from '../hooks/useReader';
import {useWorkspaceQuery} from '../hooks/useWorkspaceQuery';
import type {RootStackParamList} from '../navigation/types';
import {AppText} from '../primitives/AppText';
import {Divider} from '../primitives/Divider';
import {EmptyState} from '../primitives/EmptyState';
import {Icon} from '../primitives/Icon';
import {IconButton} from '../primitives/IconButton';
import {ListRow} from '../primitives/ListRow';
import {ContentColumn, PageHeader, Screen} from '../primitives/Screen';
import {SearchField} from '../primitives/SearchField';
import {showAlert} from '../primitives/dialogStore';
import {useTheme} from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Library'>;

export function LibraryScreen({navigation, route}: Props) {
  const {spacing, colors, iconSize} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const conversationId = route.params?.conversationId;
  const load = useCallback(async () => {
    const [catalog, recent] = await Promise.all([
      listPapers(),
      conversationId
        ? recentPaper(conversationId).catch(() => undefined)
        : undefined,
    ]);
    return {...catalog, recent: recent?.revision};
  }, [conversationId]);
  const {result, refreshing, reload} = useWorkspaceQuery(load);
  const catalog = result.status === 'ready' ? result.value : undefined;
  const needle = query.trim().toLowerCase();
  const entries =
    catalog?.entries.filter(
      item =>
        item.title.toLowerCase().includes(needle) || item.id.includes(needle),
    ) ?? [];

  const recent =
    !needle && entries.length > 1
      ? (entries.find(item => item.revision === catalog?.recent) ??
        entries.find(item => item.updatedAt > 0))
      : undefined;
  const rows = recent
    ? [recent, ...entries.filter(item => item !== recent)]
    : entries;
  function read(revision: string) {
    Keyboard.dismiss();
    navigation.popTo('Chat', {revision});
  }
  function add() {
    Keyboard.dismiss();
    promptPaper(async input => {
      setImporting(true);
      try {
        const doc = await paper(input);
        if (navigation.isFocused()) read(doc.revision);
      } catch (error) {
        if (navigation.isFocused()) showAlert('导入失败', describeError(error));
      } finally {
        setImporting(false);
      }
    });
  }

  return (
    <Screen>
      <PageHeader
        title="资料库"
        onBack={navigation.goBack}
        trailing={
          <>
            {Platform.OS === 'web' ? (
              <IconButton
                name="refresh"
                accessibilityLabel="刷新资料库"
                onPress={reload}
              />
            ) : null}
            <IconButton
              name="plus"
              accessibilityLabel="导入 arXiv 论文"
              testID="library-import"
              onPress={add}
              disabled={importing}
            />
          </>
        }
      />
      <ContentColumn style={{flex: 1}}>
        {importing || result.status === 'loading' ? (
          <ActivityIndicator
            style={{marginTop: spacing.xl}}
            color={colors.accent}
            accessibilityLabel={importing ? '正在导入论文' : '正在加载资料库'}
          />
        ) : result.status === 'error' ? (
          <EmptyState
            fill
            title="无法读取资料库"
            description={describeError(result.error)}
            action={{label: '重试', onPress: reload}}
          />
        ) : (
          <>
            {result.value.entries.length ? (
              <View style={{padding: spacing.lg, gap: spacing.md}}>
                <SearchField
                  value={query}
                  onChangeText={setQuery}
                  placeholder="搜索标题或 arXiv 编号"

                  testID="library-search"
                />
                <AppText variant="footnote" tone="secondary">
                  {needle ? '找到' : '已缓存'} {entries.length} 篇论文
                </AppText>
              </View>
            ) : null}
            {result.value.unavailable ? (
              <AppText
                tone="warning"
                variant="footnote"
                style={{padding: spacing.lg}}
              >
                {result.value.unavailable} 篇论文的缓存无法读取，请重新导入。
              </AppText>
            ) : null}
            <FlatList
              data={rows}
              style={{flex: 1}}
              contentContainerStyle={{
                flexGrow: 1,
                paddingBottom: bottom + spacing.lg,
              }}
              keyExtractor={item => item.revision}
              keyboardShouldPersistTaps="handled"
              onRefresh={reload}
              refreshing={refreshing}
              ItemSeparatorComponent={Divider}
              ListEmptyComponent={
                needle ? (
                  <EmptyState
                    fill
                    title="没有找到论文"
                    action={{label: '清除搜索', onPress: () => setQuery('')}}
                  />
                ) : (
                  <EmptyState
                    fill
                    artwork={<Icon name="book" size={iconSize.hero} />}
                    title={
                      catalog?.unavailable ? '没有可用的论文' : '还没有缓存论文'
                    }
                    description="导入 arXiv 论文后，可以在这里离线续读。"
                    action={{label: '导入论文', onPress: add}}
                  />
                )
              }
              renderItem={({item, index}) => (
                <View style={{backgroundColor: colors.surface}}>
                  {recent && index < 2 ? (
                    <AppText
                      testID={index === 0 ? 'library-recent' : undefined}
                      variant="label"
                      tone="secondary"
                      style={{
                        paddingHorizontal: spacing.lg,
                        paddingTop: spacing.lg,
                      }}
                    >
                      {index === 0 ? '最近阅读' : '其他论文'}
                    </AppText>
                  ) : null}
                  <ListRow
                    label={item.title}
                    testID={'paper-' + item.id}
                    description={[
                      'arXiv ' + item.id + ' · ' + formatFileSize(item.bytes),
                      item.section ? '上次读到 ' + item.section : undefined,
                    ]
                      .filter(Boolean)
                      .join('\n')}
                    right={<Icon name="chevronRight" tone="tertiary" />}
                    onPress={() => read(item.revision)}
                  />
                </View>
              )}
            />
          </>
        )}
      </ContentColumn>
    </Screen>
  );
}
