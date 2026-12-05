export interface HtmlPreviewProps {
  content: string;
  /** 版本不足或用户主动切换时，回到源码视图。 */
  onShowSource: () => void;
  /** 外部重新加载动作递增，强制重新加载。 */
  reloadToken?: number;
}
