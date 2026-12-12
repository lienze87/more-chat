import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import type {AssistantMessage, ChatMessage} from '../../../domain/chat/types';
import type {ReadingContext} from '../../../domain/reading';
import {
  loadMarks,
  noMarks,
  saveMark,
  useMarks,
} from '../../../features/reading/annotations';
import {availableDocuments} from '../../../features/reading/download';
import {loadDocument} from '../../../features/reading/library';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {Card} from '../../primitives/Card';
import {showAlert} from '../../primitives/dialogStore';

type OpenGroup = (revision: string, groupId: string) => void;
function Group({
  revision,
  groupId,
  title,
  openGroup,
  running,
}: {
  revision: string;
  groupId: string;
  title: string;
  openGroup: OpenGroup;
  running: boolean;
}) {
  const marks = useMarks(state => state[revision] ?? noMarks);
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!useMarks.getState()[revision])
      void loadMarks(revision).catch(() => {});
  }, [revision]);
  const group = marks.filter(item => item.groupId === groupId);
  if (!group.length && !result) return null;
  async function undo() {
    try {
      const receipt = await saveMark(await loadDocument(revision), {
        op: 'undo',
        groupId,
      });
      setResult(
        '已撤销 ' +
          receipt.removed +
          ' 条，保留 ' +
          receipt.kept +
          ' 条已编辑标注',
      );
    } catch (error) {
      showAlert('撤销失败', (error as Error).message);
    }
  }
  return (
    <Card variant="muted" testID="annotation-summary">
      <AppText variant="label">
        {title} · {group.length} 条 AI 标注
      </AppText>
      {result ? (
        <AppText variant="footnote" tone="secondary">
          {result}
        </AppText>
      ) : null}
      <View style={{flexDirection: 'row', flexWrap: 'wrap'}}>
        {group.length ? (
          <Button
            label="查看标注"
            size="sm"
            variant="plain"
            testID="group-view"
            onPress={() => openGroup(revision, groupId)}
          />
        ) : null}
        {group.some(item => !item.editedByUser) ? (
          <Button
            label="撤销本次标注"
            size="sm"
            variant="plain"
            testID="group-undo"
            disabled={running}
            onPress={() => void undo()}
          />
        ) : null}
      </View>
    </Card>
  );
}

export function AnnotationSummary({
  message,
  messages,
  reading,
  openGroup,
}: {
  message: AssistantMessage;
  messages: ChatMessage[];
  reading?: ReadingContext;
  openGroup: OpenGroup;
}) {
  if (
    !message.segments.some(
      segment =>
        segment.kind === 'client_tool' &&
        ['reader', 'code_exec'].includes(segment.call.name),
    )
  )
    return null;
  const docs = availableDocuments(
    messages.slice(0, messages.indexOf(message) + 1),
    reading,
  );
  return (
    <>
      {Array.from(docs.values(), doc => (
        <Group
          key={doc.revision_id}
          revision={doc.revision_id}
          groupId={message.id}
          title={doc.title}
          openGroup={openGroup}
          running={
            message.status === 'streaming' || message.status === 'awaiting_tool'
          }
        />
      ))}
    </>
  );
}
