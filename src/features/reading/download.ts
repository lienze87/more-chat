import {z} from 'zod';
import {arxivProvider} from '../../adapters/api/arxiv';
import {READING, WEB_TOOL_LIMITS} from '../../config/appConfig';
import type {ChatMessage, ClientToolCall} from '../../domain/chat/types';
import type {ReadingContext} from '../../domain/reading';
import {acquirePaper} from './library';

const receiptSchema = z.object({
  status: z.enum(['cached', 'downloaded']),
  document_id: z.string(),
  revision_id: z.string().min(1),
  title: z.string(),
  source: z.literal('arxiv'),
  url: z.string(),
  format: z.literal('html'),
  version: z.string().nullable(),
  size: z.int().nonnegative(),
  blocks: z.int().positive(),
});
export function downloadReceipt(call: ClientToolCall) {
  if (call.name !== 'download' || call.status !== 'completed' || !call.result)
    return;
  try {
    return receiptSchema.safeParse(JSON.parse(call.result)).data;
  } catch {
    return undefined;
  }
}

export interface DocumentAccess {
  document_id: string;
  revision_id: string;
  title: string;
}

export function availableDocuments(
  messages: readonly ChatMessage[],
  reading?: ReadingContext,
) {
  const documents = new Map<string, DocumentAccess>();
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const round of [...(message.toolRounds ?? []), message]) {
      for (const call of round.clientToolCalls) {
        const receipt = downloadReceipt(call);
        if (receipt) documents.set(receipt.revision_id, receipt);
      }
    }
  }
  if (reading && !documents.has(reading.revision)) {
    const id = arxivProvider.identifier(reading.source);
    documents.set(reading.revision, {
      revision_id: reading.revision,
      document_id: id ? 'arxiv:' + id : reading.source,
      title: reading.title,
    });
  }
  return documents;
}

const parameters = z.strictObject({
  url: z.string().trim().min(1).max(WEB_TOOL_LIMITS.maxUrlLength),
});
export function downloadTool(documents: Map<string, DocumentAccess>) {
  let calls = 0;
  const budget: {remaining: number} = {
    remaining: READING.maxDownloadBytesPerRun,
  };
  return {
    parameters,
    description:
      '按用户要求保存一篇 arXiv 论文到本地阅读资料库。url 传 arXiv 的 HTTPS 链接或编号。返回元信息，随后用 document 读取正文。每次回答最多调用 ' +
      READING.maxDownloadsPerRun +
      ' 次。',
    async execute(input: unknown, {signal}: {signal: AbortSignal}) {
      if (++calls > READING.maxDownloadsPerRun)
        throw new Error('本次回答已达到下载次数上限。');
      const {url} = parameters.parse(input);
      const id = arxivProvider.identifier(url);
      if (!id) throw new Error('仅支持 arXiv 论文链接或编号。');
      const {doc, status} = await acquirePaper(url, signal, budget);
      const receipt = receiptSchema.parse({
        status,
        document_id: 'arxiv:' + id,
        revision_id: doc.revision,
        title: doc.title,
        source: 'arxiv',
        url: doc.source,
        format: 'html',
        version: id.match(/v\d+$/)?.[0] ?? null,
        size: doc.bytes,
        blocks: doc.blocks.length,
      });
      documents.set(doc.revision, receipt);
      return {text: JSON.stringify(receipt)};
    },
  };
}
