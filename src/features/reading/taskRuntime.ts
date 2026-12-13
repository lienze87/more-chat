import {create} from 'zustand';
import {describeError} from '../../adapters/api/errors';
import {createId} from '../../adapters/platform/ids';
import {READING} from '../../config/appConfig';
import type {DocumentSnapshot, TextRange} from '../../domain/reading';
import {
  analysisBatches,
  analysisTargets,
  contentKey,
  type AnalysisContent,
  type AnalysisPlan,
} from '../../domain/readingContent';
import {hasWriteAccess} from '../chat/writeAccess';
import {
  loadContent,
  saveContent,
  savePending,
  type Checkpoint,
} from './content';
import {analysisClient, InvalidAnalysis} from './contentGeneration';

interface Progress extends Checkpoint {
  revision: string;
  total: number;
  done: number;
  failed: number;
  status: 'running' | 'paused' | 'partial' | 'completed' | 'cancelled';
  error?: string;
  current?: number;
}
export const useAnalysis = create<{progress?: Progress}>(() => ({}));
let active: AbortController | undefined;

export interface AnalysisOptions {
  resume?: Checkpoint;
  replace?: boolean;
  id?: string;
}
export async function previewAnalysis(
  doc: DocumentSnapshot,
  plan: AnalysisPlan,
  options: AnalysisOptions = {},
) {
  const targets = analysisTargets(doc, plan);
  if (!targets.length) throw new Error('此范围没有可处理的正文。');
  const {items} = await loadContent(doc.revision);
  const missing = targets.filter(range => {
    const item = items[contentKey({kind: plan.kind, range})];
    return (
      !item ||
      options.replace ||
      (options.resume?.replace && item.taskId !== options.resume.id)
    );
  });
  return {
    total: targets.length,
    missing,
    reused: targets.length - missing.length,
  };
}

async function writable() {
  if (!(await hasWriteAccess()))
    throw new Error('请在有写入权限的 MoreChat 标签页中处理。');
}
export function pauseAnalysis() {
  active?.abort();
}
export async function cancelAnalysis(revision: string, task: Checkpoint) {
  await writable();
  if (active) throw new Error('请先暂停当前任务。');
  await savePending(revision, task, true);
  const {progress} = useAnalysis.getState();
  if (progress?.id === task.id)
    useAnalysis.setState({progress: {...progress, status: 'cancelled'}});
}
export async function removeAnalysis(revision: string, item: AnalysisContent) {
  await writable();
  if (active) throw new Error('请先暂停当前任务。');
  const {items} = await loadContent(revision);
  if (items[contentKey(item)] !== item)
    throw new Error('内容已更新，请重新打开。');
  await saveContent(revision, item, true);
}

export async function runAnalysis(
  doc: DocumentSnapshot,
  plan: AnalysisPlan,
  options: AnalysisOptions = {},
) {
  await writable();
  if (active) throw new Error('已有阅读任务正在处理，请先暂停或等待完成。');
  const controller = new AbortController();
  const {signal} = controller;
  active = controller;
  const {revision, title} = doc;
  let progress: Progress | undefined;
  function publish(change: Partial<Progress>) {
    if (!progress) return;
    progress = {...progress, ...change};
    useAnalysis.setState({progress});
  }
  try {
    const {total, missing, reused} = await previewAnalysis(doc, plan, options);
    const {pending} = await loadContent(revision);
    const previous =
      options.resume ??
      pending.find(
        item =>
          !!item.replace === !!options.replace &&
          JSON.stringify(item.plan) === JSON.stringify(plan),
      );
    const id = previous?.id ?? options.id ?? createId('analysis');
    const client = missing.length ? analysisClient(signal) : undefined;
    const model = client?.model ?? previous?.model ?? '';
    const task = {
      id,
      plan,
      model,
      title,
      replace: previous?.replace ?? options.replace,
    };
    progress = {
      ...task,
      revision,
      total,
      done: reused,
      failed: 0,
      status: 'running',
    };
    if (!client) {
      if (previous) await savePending(revision, task, true);
      publish({status: 'completed'});
      return;
    }
    // 磁盘只记录未完成的计划。重新打开时按已提交的内容推导剩余目标。
    await savePending(revision, task);
    publish({});
    const {kind} = plan;
    const groups =
      kind === 'summary'
        ? missing.map(range => [range])
        : analysisBatches(doc, missing, READING.analysis);
    async function processBatch(batch: TextRange[], retry = false) {
      if (signal.aborted || !client || !progress) return;
      publish({current: batch[0].first});
      let outputs: (string | undefined)[];
      try {
        outputs = await client.generate(doc, kind, batch);
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof InvalidAnalysis)) throw error;
        outputs = batch.map(() => undefined);
      }
      const incomplete: TextRange[] = [];
      for (const [i, range] of batch.entries()) {
        if (signal.aborted) return;
        const text = outputs[i];
        if (!text) {
          incomplete.push(range);
          continue;
        }
        await saveContent(
          revision,
          {range, kind, text, model, taskId: id, createdAt: Date.now()},
          false,
          signal,
        );
        publish({done: progress.done + 1});
      }
      if (retry) publish({failed: progress.failed + incomplete.length});
      else for (const range of incomplete) await processBatch([range], true);
    }
    for (const group of groups) {
      if (signal.aborted) break;
      await processBatch(group);
    }
    if (progress.done === total) {
      await savePending(revision, task, true);
      publish({status: 'completed'});
    } else publish({status: signal.aborted ? 'paused' : 'partial'});
  } catch (error) {
    publish({
      status: 'paused',
      error: signal.aborted ? undefined : describeError(error),
    });
    if (!signal.aborted) throw error;
  } finally {
    active = undefined;
  }
}
