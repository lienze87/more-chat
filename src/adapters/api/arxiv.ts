import {fetch} from 'expo/fetch';
import {READING} from '../../config/appConfig';

function paperUrl(input: string) {
  const match =
    /^(?:https:\/\/(?:www\.)?arxiv\.org\/(?:abs|html|pdf)\/)?(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf)?(?:[?#].*)?$/i.exec(
      input.trim(),
    );
  return match ? 'https://arxiv.org/html/' + match[1].toLowerCase() : undefined;
}

async function downloadPaper(
  source: string,
  signal?: AbortSignal,
  budget?: {remaining: number},
) {
  if (paperUrl(source) !== source) throw new Error('请提供有效的 arXiv 链接。');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(abort, READING.timeoutMs);
  try {
    const response = await fetch(source, {
      signal: controller.signal,
      redirect: 'error',
      credentials: 'omit',
    });
    if (
      !response.ok ||
      !response.body ||
      !response.headers.get('content-type')?.includes('text/html')
    ) {
      throw new Error(
        '没有可读取的 HTML 版本，请查看原链接或使用本地 Markdown。',
      );
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let content = '';
    let size = 0;
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (budget) {
        const remainingBeforeChunk = budget.remaining;
        budget.remaining = Math.max(0, budget.remaining - value.byteLength);
        if (value.byteLength > remainingBeforeChunk) {
          await reader.cancel();
          throw new Error('本次回答已达到累计下载大小上限。');
        }
      }
      if (size > READING.maxBytes) {
        await reader.cancel();
        throw new Error('论文超过导入大小上限。');
      }
      content += decoder.decode(value, {stream: true});
    }
    return content + decoder.decode();
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(signal?.aborted ? '下载已停止。' : '下载超时，请重试。', {
        cause: error,
      });
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export const arxivProvider = {
  resolve: paperUrl,
  findInMessage(text: string) {
    return text.match(
      /https:\/\/(?:www\.)?arxiv\.org\/(?:abs|html|pdf)\/\d{4}\.\d{4,5}(?:v\d+)?/i,
    )?.[0];
  },
  fetch: downloadPaper,
  identifier(source: string) {
    const url = paperUrl(source);
    return url?.slice(url.lastIndexOf('/') + 1);
  },
};
