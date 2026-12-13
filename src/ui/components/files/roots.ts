import {
  APP_ROOT,
  LIBRARY_ROOT,
  SKILLS_ROOT,
  WORKSPACE_ROOT,
} from '../../../config/appConfig';
import {baseName} from '../../../utils/path';
import type {IconName} from '../../primitives/Icon';

export interface RootRow {
  icon: IconName;
  testID: string;
  /** 资料库是虚拟目录：只列出论文，不提供文件操作。 */
  library?: boolean;
}

/** 文件管理的固定入口：工作区、技能和资料库。 */
export const ROOTS: Record<string, RootRow> = {
  [WORKSPACE_ROOT]: {icon: 'folder', testID: 'files-workspace'},
  [SKILLS_ROOT]: {icon: 'extensions', testID: 'files-skills'},
  [LIBRARY_ROOT]: {icon: 'book', testID: 'files-library', library: true},
};

const labels: Record<string, string> = {
  [APP_ROOT]: '文件管理',
  [WORKSPACE_ROOT]: '工作区',
  [SKILLS_ROOT]: '技能',
  [LIBRARY_ROOT]: '资料库',
};

/** 目录名：固定入口用产品名，其余取路径最后一段。 */
export function directoryLabel(path: string) {
  return labels[path] ?? baseName(path);
}
