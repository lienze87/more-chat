import {describeError} from '../../../adapters/api/errors';
import type {DocumentSnapshot} from '../../../domain/reading';
import type {
  AnalysisContent,
  AnalysisPlan,
} from '../../../domain/readingContent';
import {resolveModel} from '../../../domain/settings/models';
import {loadContent, setContentMode} from '../../../features/reading/content';
import {useSettingsStore} from '../../../features/settings/settingsStore';
import {
  type AnalysisOptions,
  cancelAnalysis,
  pauseAnalysis,
  previewAnalysis,
  removeAnalysis,
  runAnalysis,
  useAnalysis,
} from '../../../features/reading/taskRuntime';
import {openActionMenu, showAlert} from '../../primitives/dialogStore';

const labels = {summary: '章节总结', explanation: 'AI 解析'};
const scopes = {
  selection: '选文',
  block: '本段',
  section: '本节',
  document: '全文',
};
const modes = {expanded: '展开', collapsed: '折叠', hidden: '隐藏'};
function report(error: unknown) {
  showAlert('阅读处理失败', describeError(error));
}
function title(plan: AnalysisPlan) {
  return scopes[plan.scope] + ' · ' + labels[plan.kind];
}
export function confirmAnalysis(
  doc: DocumentSnapshot,
  plan: AnalysisPlan,
  options: AnalysisOptions = {},
) {
  void previewAnalysis(doc, plan, options)
    .then(({missing, reused, total}) => {
      const {resume} = options;
      let action = options.replace ? '重新生成' : '开始处理';
      if (resume) action = missing.length ? '继续处理' : '完成任务';
      const count =
        total +
        ' 项，复用 ' +
        reused +
        ' 项，待生成 ' +
        missing.length +
        ' 项。';
      const model = resolveModel(useSettingsStore.getState().settings.model);
      const section =
        plan.scope === 'section' ? doc.blocks[plan.index].section : '';
      const message = [
        section || doc.title,
        count,
        missing.length
          ? '将分批发送所需原文给 ' + model + '，可能产生 API 费用。'
          : '已全部保存，可在阅读显示中展开。',
      ].join('\n');
      if (!missing.length && !resume) return showAlert(title(plan), message);
      const start = {
        text: action,
        onPress: () => void runAnalysis(doc, plan, options).catch(report),
      };
      if (resume)
        return openActionMenu(
          title(plan),
          [
            start,
            {
              text: '停止任务并保留结果',
              onPress: () =>
                void cancelAnalysis(doc.revision, resume).catch(report),
            },
          ],
          {message},
        );
      return showAlert(title(plan), message, [
        {text: '取消', style: 'cancel'},
        start,
      ]);
    })
    .catch(report);
}

export function manageAnalysis(doc: DocumentSnapshot, item: AnalysisContent) {
  const plan: AnalysisPlan =
    item.kind === 'summary'
      ? {kind: 'summary', scope: 'section', index: item.range.first}
      : {
          kind: 'explanation',
          scope: 'selection',
          index: item.range.first,
          selection: item.range,
        };
  openActionMenu(
    labels[item.kind],
    [
      {
        text: '重新生成',
        onPress: () => confirmAnalysis(doc, plan, {replace: true}),
      },
      {
        text: '删除',
        style: 'destructive',
        onPress: () =>
          showAlert('删除' + labels[item.kind] + '？', '原文和批注会保留。', [
            {text: '取消', style: 'cancel'},
            {
              text: '删除',
              style: 'destructive',
              onPress: () =>
                void removeAnalysis(doc.revision, item).catch(report),
            },
          ]),
      },
    ],
    {message: item.model},
  );
}
export function analysisMenu(doc: DocumentSnapshot, index: number) {
  void loadContent(doc.revision)
    .then(({pending, modes: display}) => {
      const {progress} = useAnalysis.getState();
      const running = progress?.status === 'running' ? progress : undefined;
      function modeMenu(kind: AnalysisPlan['kind']) {
        openActionMenu(
          labels[kind],
          (['expanded', 'collapsed', 'hidden'] as const).map(value => ({
            text:
              modes[value] +
              (kind === 'explanation' ? ' AI 解析' : labels[kind]),
            selected: display[kind] === value,
            onPress: () =>
              void setContentMode(doc.revision, kind, value).catch(report),
          })),
        );
      }
      return openActionMenu(
        '解析与总结',
        [
          ...(running
            ? [
                {
                  text: '暂停处理 · ' + running.done + ' / ' + running.total,
                  onPress: pauseAnalysis,
                },
              ]
            : []),
          ...pending
            .filter(task => task.id !== running?.id)
            .map(task => ({
              text:
                '待继续 · ' +
                title(task.plan) +
                (task.plan.scope === 'document'
                  ? ''
                  : ' · ' +
                    (doc.blocks[task.plan.index]?.text.slice(0, 16) ?? '')),
              onPress: () => confirmAnalysis(doc, task.plan, {resume: task}),
            })),
          {
            text: '解析本段',
            onPress: () =>
              confirmAnalysis(doc, {
                kind: 'explanation',
                scope: 'block',
                index,
              }),
          },
          {
            text: '总结本节',
            onPress: () =>
              confirmAnalysis(doc, {kind: 'summary', scope: 'section', index}),
          },
          {
            text: '批量处理',
            onPress: () =>
              openActionMenu('批量处理', [
                {
                  text: '分段解析本节',
                  onPress: () =>
                    confirmAnalysis(doc, {
                      kind: 'explanation',
                      scope: 'section',
                      index,
                    }),
                },
                {
                  text: '分段解析全文',
                  onPress: () =>
                    confirmAnalysis(doc, {
                      kind: 'explanation',
                      scope: 'document',
                      index: 0,
                    }),
                },
                {
                  text: '逐章总结',
                  onPress: () =>
                    confirmAnalysis(doc, {
                      kind: 'summary',
                      scope: 'document',
                      index: 0,
                    }),
                },
              ]),
          },
          {
            text: 'AI 解析 · ' + modes[display.explanation],
            onPress: () => modeMenu('explanation'),
          },
          {
            text: '章节总结 · ' + modes[display.summary],
            onPress: () => modeMenu('summary'),
          },
        ],
        {message: running?.title},
      );
    })
    .catch(report);
}
