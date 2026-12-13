import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Platform, View} from 'react-native';
import {describeError} from '../../../adapters/api/errors';
import {createId} from '../../../adapters/platform/ids';
import type {DocumentSnapshot} from '../../../domain/reading';
import {resolveModel} from '../../../domain/settings/models';
import {
  previewAnalysis,
  runAnalysis,
  useAnalysis,
} from '../../../features/reading/taskRuntime';
import {useSettingsStore} from '../../../features/settings/settingsStore';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {DialogSurface} from '../../primitives/DialogSurface';
import {useTheme} from '../../theme/ThemeProvider';

type Preview = {total: number; reused: number; missing: number};

/**
 * 全文总结的确认与进度弹窗。
 *
 * 弹窗只负责展示预览、进度和结果；关闭后总结仍在后台继续。
 */
export function SummaryDialog({
  doc,
  onClose,
}: {
  doc: DocumentSnapshot;
  onClose: () => void;
}) {
  const {colors, spacing, radius} = useTheme();
  const progress = useAnalysis(state =>
    state.progress?.revision === doc.revision ? state.progress : undefined,
  );
  const [preview, setPreview] = useState<Preview>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  // 只认本次点击发起的运行；上一次运行留下的进度不能冒充当前结果。
  const [runId, setRunId] = useState(() =>
    progress?.status === 'running' ? progress.id : undefined,
  );
  const run = runId && progress?.id === runId ? progress : undefined;
  const phase = run
    ? run.status === 'running'
      ? 'running'
      : 'result'
    : error
      ? 'error'
      : loading
        ? 'loading'
        : preview?.missing
          ? 'confirm'
          : 'saved';
  const model = resolveModel(useSettingsStore(state => state.settings.model));

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const {total, reused, missing} = await previewAnalysis(doc);
        if (active) setPreview({total, reused, missing: missing.length});
      } catch (next) {
        if (active) setError(describeError(next));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [doc]);

  // 目录页本身在 Modal 里，Android 返回键由页面转到 onRequestClose；Web 补 Esc。
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const start = (replace: boolean) => {
    const id = createId('analysis');
    setRunId(id);
    setError(undefined);
    void (async () => {
      try {
        await runAnalysis(doc, {replace, id});
      } catch (next) {
        setError(describeError(next));
      }
    })();
  };

  const ratio = run?.total ? Math.min(1, run.done / run.total) : 0;
  const section =
    run?.current === undefined ? undefined : doc.blocks[run.current]?.section;
  const title = {
    running: '正在总结',
    result: run?.status === 'completed' ? '总结完成' : '总结未完成',
    error: '无法总结',
    loading: '整体总结',
    confirm: '整体总结',
    saved: '全文总结已保存',
  }[phase];
  const actions: {
    label: string;
    variant?: 'secondary';
    testID?: string;
    onPress: () => void;
  }[] =
    phase === 'running'
      ? [
          {
            label: '收起',
            variant: 'secondary',
            testID: 'summary-close',
            onPress: onClose,
          },
        ]
      : phase === 'result'
        ? [
            {
              label: '关闭',
              variant: 'secondary',
              testID: 'summary-close',
              onPress: onClose,
            },
            run?.status === 'completed'
              ? {
                  label: '重新生成全部',
                  testID: 'summary-regenerate',
                  onPress: () => start(true),
                }
              : {
                  label: '重试缺失章节',
                  testID: 'summary-retry',
                  onPress: () => start(false),
                },
          ]
        : phase === 'confirm'
          ? [
              {label: '取消', variant: 'secondary', onPress: onClose},
              {
                label: preview?.reused ? '继续处理' : '开始处理',
                testID: 'summary-start',
                onPress: () => start(false),
              },
            ]
          : phase === 'saved'
            ? [
                {
                  label: '关闭',
                  variant: 'secondary',
                  testID: 'summary-close',
                  onPress: onClose,
                },
                {
                  label: '重新生成全部',
                  testID: 'summary-regenerate',
                  onPress: () => start(true),
                },
              ]
            : phase === 'error'
              ? [
                  {
                    label: '关闭',
                    variant: 'secondary',
                    testID: 'summary-close',
                    onPress: onClose,
                  },
                ]
              : [{label: '取消', variant: 'secondary', onPress: onClose}];

  return (
    <DialogSurface testID="summary-dialog" onDismiss={onClose}>
      <AppText variant="title">{title}</AppText>

      {phase === 'running' ? (
        <>
          <AppText tone="secondary">
            正在生成全文总结，已完成 {run?.done ?? 0} / {run?.total ?? 0} 项。
          </AppText>
          <View
            testID="summary-progress"
            style={{
              height: spacing.xs + spacing.xxs,
              borderRadius: radius.pill,
              backgroundColor: colors.surfaceMuted,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                width: `${Math.round(ratio * 100)}%`,
                height: '100%',
                backgroundColor: colors.accent,
              }}
            />
          </View>
          {section ? (
            <AppText variant="footnote" tone="tertiary">
              当前章节：{section}
            </AppText>
          ) : null}
          <AppText variant="footnote" tone="tertiary">
            关闭弹窗后会在后台继续，完成后可在章节下方查看。
          </AppText>
        </>
      ) : phase === 'result' && run ? (
        <>
          <AppText tone="secondary">
            {run.status === 'completed'
              ? '已完成全文总结，结果显示在对应章节下方。'
              : `已完成 ${run.done} / ${run.total} 项。`}
          </AppText>
          {run.status !== 'completed' && run.error ? (
            <AppText testID="summary-error" variant="footnote" tone="danger">
              {run.error}
            </AppText>
          ) : null}
          {run.status !== 'completed' ? (
            <AppText variant="footnote" tone="tertiary">
              再次生成会复用已保存的章节，只补缺失项。
            </AppText>
          ) : null}
        </>
      ) : phase === 'error' ? (
        <AppText testID="summary-error" tone="danger">
          {error}
        </AppText>
      ) : phase === 'loading' ? (
        <View style={{alignItems: 'center', paddingVertical: spacing.lg}}>
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="正在准备总结"
          />
        </View>
      ) : preview ? (
        <>
          <AppText tone="secondary">
            共 {preview.total} 项，复用 {preview.reused} 项，待生成{' '}
            {preview.missing} 项。
          </AppText>
          <AppText variant="footnote" tone="tertiary">
            {preview.missing
              ? `将逐章发送所需原文给 ${model}，可能产生 API 费用。`
              : '所有章节都已生成，重新生成会覆盖现有结果。'}
          </AppText>
        </>
      ) : null}

      <View
        style={{
          flexDirection: 'row',
          gap: spacing.sm,
          paddingTop: spacing.sm,
        }}
      >
        {actions.map(action => (
          <Button key={action.testID ?? action.label} fullWidth {...action} />
        ))}
      </View>
    </DialogSurface>
  );
}
