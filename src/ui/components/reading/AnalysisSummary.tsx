import React from 'react';
import {View} from 'react-native';
import {z} from 'zod';
import type {AssistantMessage} from '../../../domain/chat/types';
import {planSchema} from '../../../domain/readingContent';
import {loadDocument} from '../../../features/reading/library';
import {
  pauseAnalysis,
  useAnalysis,
} from '../../../features/reading/taskRuntime';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {Card} from '../../primitives/Card';
import {showAlert} from '../../primitives/dialogStore';
import {confirmAnalysis} from './analysisMenu';

const proposal = z.object({
  status: z.literal('awaiting_confirmation'),
  revision_id: z.string(),
  title: z.string(),
  plan: planSchema,
  total: z.int().positive(),
});
type Open = (revision: string, index?: number) => void;
export function AnalysisSummary({
  message,
  open,
}: {
  message: AssistantMessage;
  open: Open;
}) {
  return message.segments.map(segment => {
    if (
      segment.kind !== 'client_tool' ||
      segment.call.name !== 'reader' ||
      segment.call.status !== 'completed' ||
      !segment.call.result
    )
      return null;
    try {
      const {
        revision_id: revision,
        title,
        plan,
        total,
      } = proposal.parse(JSON.parse(segment.call.result));
      const id = message.id + ':' + segment.call.id;
      return (
        <Card key={id} variant="muted" testID="analysis-proposal">
          <AppText variant="label">
            {title} · {plan.kind === 'summary' ? '章节总结' : 'AI 解析'} ·{' '}
            {total} 项
          </AppText>
          <View style={{flexDirection: 'row', flexWrap: 'wrap'}}>
            <Button
              label="打开原文"
              size="sm"
              variant="plain"
              onPress={() => open(revision, plan.index)}
            />
            <Button
              label="查看处理计划"
              size="sm"
              variant="plain"
              onPress={() =>
                void loadDocument(revision)
                  .then(doc => confirmAnalysis(doc, plan, {id}))
                  .catch(error => showAlert('无法打开文档', error.message))
              }
            />
          </View>
        </Card>
      );
    } catch {
      return null;
    }
  });
}

export function AnalysisProgress({open}: {open: Open}) {
  const progress = useAnalysis(state => state.progress);
  if (!progress || progress.status === 'cancelled') return null;
  const running = progress.status === 'running';
  const label = {
    running: '处理中',
    paused: '已暂停',
    partial: '部分失败',
    completed: '已完成',
  }[progress.status];
  return (
    <View style={{flexDirection: 'row', alignItems: 'center'}}>
      <View style={{flex: 1}}>
        <Button
          label={
            label +
            ' ' +
            progress.done +
            '/' +
            progress.total +
            ' · ' +
            progress.title
          }
          size="sm"
          variant="plain"
          testID="analysis-open"
          onPress={() => open(progress.revision, progress.current)}
        />
      </View>
      <Button
        label={running ? '暂停' : '关闭'}
        size="sm"
        variant="plain"
        testID="analysis-control"
        onPress={
          running
            ? pauseAnalysis
            : () => useAnalysis.setState({progress: undefined})
        }
      />
    </View>
  );
}
