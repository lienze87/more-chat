import {useWorkspaceQuery} from '../../hooks/useWorkspaceQuery';
import React, {useCallback, useRef} from 'react';
import {ActivityIndicator, View} from 'react-native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {describeError} from '../../../adapters/api/errors';
import type {DocumentSnapshot, ReadingPosition} from '../../../domain/reading';
import {loadDocument, loadPosition} from '../../../features/reading/library';
import {baseName} from '../../../utils/path';
import {openMarkdown} from '../../hooks/openMarkdown';
import {useReader} from '../../hooks/useReader';
import type {RootStackParamList} from '../../navigation/types';
import {Button} from '../../primitives/Button';
import {EmptyState} from '../../primitives/EmptyState';
import {IconButton} from '../../primitives/IconButton';
import {ContentColumn, PageHeader, Screen} from '../../primitives/Screen';
import {showAlert} from '../../primitives/dialogStore';
import {useTheme} from '../../theme/ThemeProvider';
import {AnnotationPanel} from './AnnotationPanel';
import {ReaderContents} from './ReaderContents';
import {ReaderActions} from './ReaderNavigation';
import {ReaderViewport} from './ReadingLayout';

type Navigation = NativeStackNavigationProp<RootStackParamList, 'FilePreview'>;
type Session = {doc: DocumentSnapshot; initial: ReadingPosition};
type Props = {navigation: Navigation} & (
  | {revision: string}
  | {
      path: string;
      content: string;
      onSource: () => void;
      onActions: () => void;
      children: React.ReactNode;
    }
);

export function ReaderPreview(props: Props) {
  const {navigation} = props;
  const file = 'path' in props ? props : undefined;
  const revision = 'revision' in props ? props.revision : undefined;
  const path = file?.path;
  const content = file?.content;
  // 从相对链接返回时复用已选择的版本，保留正文滚动位置。
  const opened = useRef<
    | {path?: string; content?: string; revision?: string; session: Session}
    | undefined
  >(undefined);
  const load = useCallback(async () => {
    const previous = opened.current;
    if (
      previous &&
      previous.path === path &&
      previous.content === content &&
      previous.revision === revision
    )
      return previous.session;
    const doc =
      path !== undefined
        ? await openMarkdown(path, content)
        : await loadDocument(revision!);
    const initial = await loadPosition(doc.revision);
    const session = {doc, initial};
    opened.current = {path, content, revision, session};
    return session;
  }, [path, content, revision]);
  const {result, reload} = useWorkspaceQuery(load);
  const session = result.status === 'ready' ? result.value : undefined;
  return (
    <Screen edges={['top', 'bottom']} background="surface">
      <PageHeader
        title={file ? baseName(file.path) : (session?.doc.title ?? '论文预览')}
        onBack={() => navigation.goBack()}
        trailing={
          file ? (
            <>
              <IconButton
                name="code"
                accessibilityLabel="查看文本"
                onPress={file.onSource}
              />
              <IconButton
                name="more"
                accessibilityLabel="文件操作"
                onPress={file.onActions}
              />
            </>
          ) : undefined
        }
      />
      {file?.children}
      {session ? (
        <PreviewBody session={session} navigation={navigation} />
      ) : result.status === 'error' ? (
        <EmptyState
          title="无法打开文档"
          description={describeError(result.error)}
          action={{label: '重试', onPress: reload}}
        />
      ) : (
        <ActivityIndicator
          style={{flex: 1}}
          accessibilityLabel="正在打开文档"
        />
      )}
    </Screen>
  );
}

function PreviewBody({
  session,
  navigation,
}: {
  session: Session;
  navigation: Navigation;
}) {
  const {spacing, colors} = useTheme();
  const reader = useReader({mode: 'preview', session}, path => {
    if (path !== session.doc.source) navigation.push('FilePreview', {path});
  });
  async function collaborate() {
    try {
      await reader.saveProgress();
      if (navigation.isFocused())
        navigation.popTo('Chat', {revision: session.doc.revision});
    } catch (error) {
      showAlert('无法进入协作', describeError(error));
    }
  }
  return (
    <View style={{flex: 1}} testID="reader-preview-page">
      <ReaderViewport
        reader={reader}
        showSelectionBar={!!reader.selection && !reader.sheet}
      />
      <ContentColumn
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        <ReaderActions reader={reader} />
        <Button
          label="进入协作"
          testID="reader-collaborate"
          disabled={!reader.ready}
          onPress={() => void collaborate()}
        />
      </ContentColumn>
      {reader.sheet ? (
        <AnnotationPanel
          key={reader.sheet.groupId ?? reader.sheet.kind ?? 'list'}
          reader={reader}
        />
      ) : null}
      {reader.contentsOpen ? <ReaderContents reader={reader} /> : null}
    </View>
  );
}
