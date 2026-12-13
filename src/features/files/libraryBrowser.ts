import {FILE_BROWSER_LIMITS, LIBRARY_ROOT} from '../../config/appConfig';
import {listPapers, recentPaper, type PaperEntry} from '../reading/library';
import type {BrowserEntry} from './workspaceBrowser';

/** 文件管理根目录中的资料库入口；只是界面路径，不参与文件读写。 */
export const libraryDirectory: BrowserEntry = {
  path: LIBRARY_ROOT,
  name: '资料库',
  type: 'directory',
};

/** 文件管理中的论文行：路径是界面路径，点击由文件页打开阅读版本。 */
export interface PaperBrowserEntry {
  type: 'paper';
  path: string;
  paper: PaperEntry;
}

function paperEntry(paper: PaperEntry): PaperBrowserEntry {
  return {
    type: 'paper',
    path: `${LIBRARY_ROOT}/${paper.revision}`,
    paper,
  };
}

export interface LibraryResult {
  entries: PaperBrowserEntry[];
  unavailable: number;
  /** 当前对话有最近阅读的论文，仅用于「最近阅读」分组。 */
  recent?: boolean;
}

export async function browseLibrary(
  conversationId?: string,
): Promise<LibraryResult> {
  const {entries: papers, unavailable} = await listPapers();
  const entries = papers.map(paperEntry);
  const recent = conversationId
    ? await recentPaper(conversationId).catch(() => undefined)
    : undefined;
  const index = recent
    ? entries.findIndex(entry => entry.paper.revision === recent.revision)
    : -1;
  if (entries.length <= 1 || index < 0) return {entries, unavailable};
  return {
    entries: [entries[index], ...entries.filter((_, i) => i !== index)],
    unavailable,
    recent: true,
  };
}

/** 论文按标题或 arXiv 编号匹配，与文件名、技能名共用同一个搜索入口。 */
export async function searchPapers(
  query: string,
): Promise<{entries: PaperBrowserEntry[]; total: number}> {
  const needle = query.trim().toLowerCase();
  if (!needle) return {entries: [], total: 0};
  const {entries} = await listPapers();
  const matches = entries.filter(
    paper =>
      paper.title.toLowerCase().includes(needle) ||
      paper.id.toLowerCase().includes(needle),
  );
  return {
    entries: matches
      .slice(0, FILE_BROWSER_LIMITS.maxSearchResults)
      .map(paperEntry),
    total: matches.length,
  };
}
