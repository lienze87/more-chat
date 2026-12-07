/**
 * 默认模型与图片能力提示。
 *
 * 可选模型列表来自 `/models`（`adapters/api/modelsClient`），这里只保留兜底值
 * 和接口无从得知的图片能力。
 */
export const DEFAULT_MODEL = 'deepseek-flash';

/** `/models` 不返回模态信息，未列出的模型按不支持图片处理。 */
const VISION_MODELS = new Set([
  'deepseek-flash',
  'deepseek-v4-flash-vision-exp',
]);

/** 空白模型名回退到默认模型，其余值只做 trim。 */
export function resolveModel(model: string): string {
  return model.trim() || DEFAULT_MODEL;
}

/** 当前模型是否支持图片输入；未知模型按不支持处理。 */
export function modelSupportsImages(model: string): boolean {
  return VISION_MODELS.has(resolveModel(model));
}
