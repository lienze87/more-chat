import {fetch as expoFetch} from 'expo/fetch';
import {createClientTools} from '../../src/features/extensions/clientTools';
import {readingStorage} from '../../src/adapters/data/readingStorage';
import {READING} from '../../src/config/appConfig';

jest.mock('expo/fetch', () => ({fetch: jest.fn()}));
jest.mock('../../src/adapters/data/readingStorage', () => ({
  readingStorage: {get: jest.fn(), set: jest.fn()},
}));
const url = 'https://arxiv.org/abs/1706.03762v7';
const call = (name: string, args: object) => ({
  id: 'call',
  name,
  argumentsText: JSON.stringify(args),
});
beforeEach(() => jest.clearAllMocks());

it('拒绝其他来源、脚本下载和未授权版本', async () => {
  const tools = createClientTools([], false);
  const signal = new AbortController().signal;
  await expect(
    tools.execute(
      call('download', {url: 'https://example.com/abs/1706.03762'}),
      signal,
    ),
  ).rejects.toThrow('arXiv');
  await expect(
    tools.execute(
      call('code_exec', {
        code: 'return await tools.call("download",{url:"1706.03762"})',
      }),
      signal,
    ),
  ).rejects.toThrow('脚本可调用的工具');
  await expect(
    tools.execute(
      call('document', {op: 'read', revision_id: 'unknown'}),
      signal,
    ),
  ).rejects.toThrow('未关联');
  expect(readingStorage.get).not.toHaveBeenCalled();
  expect(expoFetch).not.toHaveBeenCalled();
});

it('取消传递到网络请求，失败不发布快照', async () => {
  const tools = createClientTools([], false);
  const controller = new AbortController();
  jest.mocked(expoFetch).mockImplementationOnce(async (_, init) => {
    controller.abort();
    expect(init?.signal?.aborted).toBe(true);
    throw new Error('aborted');
  });
  await expect(
    tools.execute(call('download', {url}), controller.signal),
  ).rejects.toThrow('停止');
  expect(readingStorage.set).not.toHaveBeenCalled();
  const result = await tools.execute(
    call('document', {op: 'list'}),
    new AbortController().signal,
  );
  expect(JSON.parse(result.text).documents).toEqual([]);
});

it('每轮下载次数有上限，失败请求同样计数', async () => {
  const tools = createClientTools([], false);
  const request = () =>
    tools.execute(call('download', {url}), new AbortController().signal);
  for (let i = 0; i < READING.maxDownloadsPerRun; i++) {
    jest.mocked(expoFetch).mockRejectedValueOnce(new Error('offline'));
    await expect(request()).rejects.toThrow('offline');
  }
  await expect(request()).rejects.toThrow('下载次数上限');
  expect(expoFetch).toHaveBeenCalledTimes(READING.maxDownloadsPerRun);
});
