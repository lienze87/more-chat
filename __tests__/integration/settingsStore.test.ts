import AsyncStorage from '@react-native-async-storage/async-storage';
import {fetchModels} from '../../src/adapters/api/modelsClient';
import {STORAGE_KEYS} from '../../src/config/appConfig';
import {useSettingsStore} from '../../src/features/settings/settingsStore';

jest.mock('../../src/adapters/api/modelsClient', () => ({
  fetchModels: jest.fn(),
}));

const mockFetchModels = jest.mocked(fetchModels);

it('persists the latest text settings 300 ms after the last edit', async () => {
  jest.useFakeTimers();
  try {
    await AsyncStorage.clear();
    const {updateSettings} = useSettingsStore.getState();
    updateSettings({location: '上'});
    await jest.advanceTimersByTimeAsync(200);
    updateSettings({location: '上海', systemPrompt: '先给结论'});

    expect(useSettingsStore.getState().settings).toMatchObject({
      location: '上海',
      systemPrompt: '先给结论',
    });
    await jest.advanceTimersByTimeAsync(299);
    expect(await AsyncStorage.getItem(STORAGE_KEYS.settings)).toBeNull();

    await jest.advanceTimersByTimeAsync(1);
    const persisted = await AsyncStorage.getItem(STORAGE_KEYS.settings);
    expect(JSON.parse(persisted ?? 'null')).toMatchObject({
      location: '上海',
      systemPrompt: '先给结论',
    });
  } finally {
    jest.useRealTimers();
  }
});

describe('model catalog', () => {
  let release: ((models: {id: string}[]) => void) | undefined;

  beforeEach(() => {
    mockFetchModels.mockReset();
    release = undefined;
  });

  it('reuses the cached list for the same endpoint', async () => {
    useSettingsStore.getState().updateSettings({baseUrl: 'https://cache.test'});
    mockFetchModels.mockResolvedValue([{id: 'm-one'}, {id: 'm-two'}]);

    await expect(useSettingsStore.getState().loadModels()).resolves.toEqual([
      'm-one',
      'm-two',
    ]);
    await expect(useSettingsStore.getState().loadModels()).resolves.toEqual([
      'm-one',
      'm-two',
    ]);

    expect(mockFetchModels).toHaveBeenCalledTimes(1);
    expect(useSettingsStore.getState().availableModels).toEqual([
      'm-one',
      'm-two',
    ]);
  });

  it('shares one request between concurrent callers', async () => {
    useSettingsStore
      .getState()
      .updateSettings({baseUrl: 'https://dedupe.test'});
    mockFetchModels.mockImplementationOnce(
      () => new Promise(resolve => (release = resolve)),
    );

    const first = useSettingsStore.getState().loadModels();
    const second = useSettingsStore.getState().loadModels();
    expect(useSettingsStore.getState().modelsLoading).toBe(true);
    release?.([{id: 'shared'}]);

    await expect(Promise.all([first, second])).resolves.toEqual([
      ['shared'],
      ['shared'],
    ]);
    expect(mockFetchModels).toHaveBeenCalledTimes(1);
    expect(useSettingsStore.getState().modelsLoading).toBe(false);
  });

  it('refetches after the endpoint changes', async () => {
    useSettingsStore.getState().updateSettings({baseUrl: 'https://first.test'});
    mockFetchModels.mockResolvedValueOnce([{id: 'first'}]);
    await expect(useSettingsStore.getState().loadModels()).resolves.toEqual([
      'first',
    ]);

    useSettingsStore
      .getState()
      .updateSettings({baseUrl: 'https://second.test'});
    mockFetchModels.mockResolvedValueOnce([{id: 'second'}]);
    await expect(useSettingsStore.getState().loadModels()).resolves.toEqual([
      'second',
    ]);

    expect(mockFetchModels).toHaveBeenCalledTimes(2);
  });

  it('clears the loading flag when the request fails', async () => {
    useSettingsStore.getState().updateSettings({baseUrl: 'https://fail.test'});
    mockFetchModels.mockRejectedValueOnce(new Error('boom'));

    await expect(useSettingsStore.getState().loadModels()).rejects.toThrow(
      'boom',
    );
    expect(useSettingsStore.getState().modelsLoading).toBe(false);
  });
});
