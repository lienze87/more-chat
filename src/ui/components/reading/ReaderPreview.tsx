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
import {EmptyState} from '../../primitives/EmptyState';
import {IconButton} from '../../primitives/IconButton';
import {PageHeader, Screen} from '../../primitives/Screen';
import {layout} from '../../theme/tokens';
import {useTheme} from '../../theme/ThemeProvider';
import {AnnotationPanel} from './AnnotationPanel';
import {ReaderContents} from './ReaderContents';
import {FloatingButton, ReaderActions} from './ReaderNavigation';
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
  const {spacing} = useTheme();
  const reader = useReader({mode: 'preview', session}, path => {
    if (path !== session.doc.source) navigation.push('FilePreview', {path});
  });
  return (
    <View style={{flex: 1}} testID="reader-preview-page">
      <ReaderViewport
        reader={reader}
        showSelectionBar={!!reader.selection && !reader.sheet}
      />
      {/* 与协作模式一致：操作栏悬浮在正文上，不参与视口高度计算；标注页打开时隐藏。 */}
      {!reader.sheet ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: spacing.sm,
          }}
        >
          <View
            pointerEvents="box-none"
            style={{
              width: '100%',
              maxWidth: layout.contentMaxWidth,
              alignSelf: 'center',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: spacing.md,
            }}
          >
            <FloatingButton
              name="close"
              accessibilityLabel="退出预览"
              testID="reader-exit"
              onPress={() => navigation.goBack()}
            />
            <ReaderActions reader={reader} floating />
          </View>
        </View>
      ) : null}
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
