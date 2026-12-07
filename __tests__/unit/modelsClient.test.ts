import {fetch as expoFetch} from 'expo/fetch';
import {MODEL_CATALOG_LIMITS} from '../../src/config/appConfig';
import {describeError, MissingApiKeyError} from '../../src/adapters/api/errors';
import {fetchModels, modelsUrl} from '../../src/adapters/api/modelsClient';

jest.mock('expo/fetch', () => ({fetch: jest.fn()}));

const mockFetch = jest.mocked(expoFetch);

function respond(body: unknown, status = 200) {
  mockFetch.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as Awaited<ReturnType<typeof expoFetch>>);
}

const options = {apiKey: 'sk-test', baseUrl: 'https://api.deepseek.com'};

beforeEach(() => {
  mockFetch.mockReset();
});

describe('modelsUrl', () => {
  it('normalizes chat base URLs to the models endpoint', () => {
    expect(modelsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/models',
    );
    expect(modelsUrl('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/v1/models',
    );
    expect(modelsUrl('https://api.deepseek.com/v1/chat/completions')).toBe(
      'https://api.deepseek.com/v1/models',
    );
    expect(modelsUrl('  ')).toBe('https://api.deepseek.com/models');
    expect(modelsUrl('https://proxy.test/v1/models/')).toBe(
      'https://proxy.test/v1/models',
    );
  });
});

describe('fetchModels', () => {
  it('parses ids, drops duplicates and blanks, and keeps API order', async () => {
    respond({
      object: 'list',
      data: [
        {id: 'deepseek-flash'},
        {id: 'deepseek-v4-pro'},
        {id: ' deepseek-flash '},
        {id: '   '},
      ],
    });

    const models = await fetchModels(options);

    expect(models).toEqual([{id: 'deepseek-flash'}, {id: 'deepseek-v4-pro'}]);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.deepseek.com/models',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({Authorization: 'Bearer sk-test'}),
      }),
    );
  });

  it('caps the list so the menu stays scrollable', async () => {
    const many = Array.from(
      {length: MODEL_CATALOG_LIMITS.maxModels + 5},
      (_, index) => ({id: `model-${index}`}),
    );
    respond({data: many});

    const models = await fetchModels(options);

    expect(models).toHaveLength(MODEL_CATALOG_LIMITS.maxModels);
  });

  it('requires an API key before calling the network', async () => {
    await expect(
      fetchModels({...options, apiKey: '  '}),
    ).rejects.toBeInstanceOf(MissingApiKeyError);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('maps HTTP failures to actionable copy', async () => {
    respond({error: {message: 'Authentication Fails'}}, 401);
    const error = await fetchModels(options).catch(caught => caught);
    expect(describeError(error)).toBe('API Key 无效或已过期，请在设置中检查。');

    respond('', 404);
    const notFound = await fetchModels(options).catch(caught => caught);
    expect(describeError(notFound)).toBe(
      '接口地址不存在，请检查 Base URL（默认 https://api.deepseek.com）。',
    );
  });

  it('rejects payloads that are not a model list', async () => {
    respond({data: 'nope'});
    await expect(fetchModels(options)).rejects.toThrow('数据格式');
  });

  it('reports network failures without leaking the key', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Network request failed'));
    const error = await fetchModels(options).catch(caught => caught);
    expect(describeError(error)).toBe('网络连接失败，请检查网络后重试。');
    expect(String(error)).not.toContain('sk-test');
  });
});
