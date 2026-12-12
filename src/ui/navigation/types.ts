export type RootStackParamList = {
  /** 首页：始终停留在某一段对话上，对话切换在页面内部完成。 */
  Chat: {revision?: string} | undefined;
  Settings: undefined;
  Files: undefined;
  Library: undefined;
  FilePreview: {path: string};
};
