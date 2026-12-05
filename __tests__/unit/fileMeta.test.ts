import {formatFileSize, formatModifiedTime} from '../../src/utils/fileMeta';

describe('formatFileSize', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1024, '1.0 KB'],
    [10 * 1024, '10 KB'],
    [1024 * 1024, '1.0 MB'],
    [undefined, ''],
  ] as const)('formats %s as %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});

describe('formatModifiedTime', () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime();
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  it.each([
    [now - 30_000, '刚刚'],
    [now - 5 * minute, '5 分钟前'],
    [now - 3 * hour, '3 小时前'],
    [now - 25 * hour, '昨天'],
    [now - 3 * day, '3 天前'],
  ] as const)('formats %s as %s', (mtime, expected) => {
    expect(formatModifiedTime(mtime, now)).toBe(expected);
  });

  it('falls back to a date for old or future timestamps', () => {
    expect(formatModifiedTime(now - 30 * day, now)).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    expect(formatModifiedTime(now + day, now)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(formatModifiedTime(undefined, now)).toBe('');
  });
});
