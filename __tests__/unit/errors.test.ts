import {z} from 'zod';
import {describeError} from '../../src/adapters/api/errors';

it('将校验和解析失败转成可读提示', () => {
  const result = z
    .object({kind: z.literal('summary')})
    .safeParse({kind: 'explanation'});
  expect(result.success).toBe(false);
  const error = result.success ? undefined : result.error;
  expect(describeError(error)).toBe('数据格式不正确，请检查后重试。');
  expect(describeError(new SyntaxError('Unexpected token'))).toBe(
    '数据格式不正确，请检查后重试。',
  );
});
