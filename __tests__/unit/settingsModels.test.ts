import {
  DEFAULT_MODEL,
  modelSupportsImages,
  resolveModel,
} from '../../src/domain/settings/models';
import {DEFAULT_SETTINGS} from '../../src/domain/settings/types';

describe('model catalog', () => {
  it('falls back to the default model before the first selection', () => {
    expect(DEFAULT_SETTINGS.model).toBe(DEFAULT_MODEL);
  });

  it('resolves blank and padded model names', () => {
    expect(resolveModel('')).toBe(DEFAULT_MODEL);
    expect(resolveModel('   ')).toBe(DEFAULT_MODEL);
    expect(resolveModel('  deepseek-v4-pro  ')).toBe('deepseek-v4-pro');
  });

  it('keeps image support in a local capability list', () => {
    expect(modelSupportsImages('deepseek-flash')).toBe(true);
    expect(modelSupportsImages(' deepseek-flash ')).toBe(true);
    expect(modelSupportsImages('deepseek-v4-pro')).toBe(false);
    expect(modelSupportsImages('deepseek-v4-flash-vision-exp')).toBe(true);
    expect(modelSupportsImages('unknown-model')).toBe(false);
    expect(modelSupportsImages('')).toBe(true);
  });
});
