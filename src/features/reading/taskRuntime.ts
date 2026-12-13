import {create} from 'zustand';
import {describeError} from '../../adapters/api/errors';
import {createId} from '../../adapters/platform/ids';
import type {DocumentSnapshot, TextRange} from '../../domain/reading';
import {analysisTargets, contentKey} from '../../domain/readingContent';
import {hasWriteAccess} from '../chat/writeAccess';
import {loadContent, saveContent} from './content';
import {analysisClient, InvalidAnalysis} from './contentGeneration';

interface Progress {
  id: string;
  revision: string;
  total: number;
  done: number;
  failed: number;
  status: 'running' | 'completed' | 'partial' | 'failed';
  error?: string;
  current?: number;
}
export const useAnalysis = create<{progress?: Progress}>(() => ({}));
let running = false;

export interface AnalysisOptions {
  replace?: boolean;
  /** 由界面预先创建，便于把进度和本次点击对应起来。 */
  id?: string;
}
export async function previewAnalysis(
  doc: DocumentSnapshot,
  options: AnalysisOptions = {},
) {
  const targets = analysisTargets(doc);
  const {items} = await loadContent(doc.revision);
  const missing = targets.filter(
    range => options.replace || !items[contentKey(range)],
  );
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
export async function runAnalysis(
  doc: DocumentSnapshot,
  options: AnalysisOptions = {},
) {
  await writable();
  if (running) throw new Error('已有章节总结正在处理，请等待完成。');
  running = true;
  const {revision} = doc;
  let progress: Progress | undefined;
  function publish(change: Partial<Progress>) {
    if (!progress) return;
    progress = {...progress, ...change};
    useAnalysis.setState({progress});
  }
  try {
    const {total, missing, reused} = await previewAnalysis(doc, options);
    const id = options.id ?? createId('analysis');
    if (!missing.length) {
      progress = {
        id,
        revision,
        total,
        done: reused,
        failed: 0,
        status: 'completed',
      };
      publish({});
      return;
    }
    const client = analysisClient();
    const model = client.model;
    progress = {
      id,
      revision,
      total,
      done: reused,
      failed: 0,
      status: 'running',
    };
    // 每条结果保存后立即可复用；重新生成只补齐缺失章节。
    publish({});
    async function process(range: TextRange, retry = false) {
      if (!progress) return;
      publish({current: range.first});
      let text: string | undefined;
      try {
        text = await client.generate(doc, range);
      } catch (error) {
        if (!(error instanceof InvalidAnalysis)) throw error;
      }
      if (!text) {
        if (retry) publish({failed: progress.failed + 1});
        else await process(range, true);
        return;
      }
      await saveContent(revision, {
        range,
        kind: 'summary',
        text,
        model,
        taskId: id,
        createdAt: Date.now(),
      });
      publish({done: progress.done + 1});
    }
    for (const range of missing) await process(range);
    if (progress.done === total) {
      publish({status: 'completed'});
    } else publish({status: 'partial'});
  } catch (error) {
    publish({
      status: 'failed',
      error: describeError(error),
    });
    throw error;
  } finally {
    running = false;
  }
}
