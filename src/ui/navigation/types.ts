export type RootStackParamList = {
  /** 首页：始终停留在某一段对话上，对话切换在页面内部完成。 */
  Chat: {revision?: string} | undefined;
  Settings: undefined;
  SettingsDetail: {category: keyof typeof settingsCategories};
  Files: {path?: string; conversationId?: string} | undefined;
  FilePreview: {path: string} | {revision: string};
};

export const settingsCategories = {
  api: '接口与模型',
  capabilities: '对话能力',
  profile: '用户信息',
  instructions: '自定义指令',
  appearance: '外观',
  reader: '阅读器配置',
  data: '数据管理',
  about: '关于',
} as const;
