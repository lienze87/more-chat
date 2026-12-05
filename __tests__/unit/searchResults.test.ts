import {
  groupSearchResults,
  relativeDirectory,
  searchGroupLabel,
} from '../../src/features/files/searchResults';
import type {BrowserEntry} from '../../src/features/files/workspaceBrowser';

const entries: BrowserEntry[] = [
  {path: 'workspace/a.md', name: 'a.md', type: 'file'},
  {
    path: 'workspace/reports/weekly.md',
    name: 'weekly.md',
    type: 'file',
  },
  {path: 'workspace/b.md', name: 'b.md', type: 'file'},
  {
    path: 'workspace/reports/nested/notes.txt',
    name: 'notes.txt',
    type: 'file',
  },
  {path: 'skills/demo/SKILL.md', name: 'SKILL.md', type: 'file'},
];

describe('relativeDirectory', () => {
  it('returns the directory path including its root', () => {
    expect(relativeDirectory('workspace/a.md')).toBe('workspace');
    expect(relativeDirectory('workspace/reports/weekly.md')).toBe(
      'workspace/reports',
    );
    expect(relativeDirectory('workspace/reports/nested/notes.txt')).toBe(
      'workspace/reports/nested',
    );
    expect(relativeDirectory('skills/demo/SKILL.md')).toBe('skills/demo');
    expect(relativeDirectory('a.md')).toBe('');
  });
});

describe('groupSearchResults', () => {
  it('groups by directory and keeps the incoming order', () => {
    expect(groupSearchResults(entries)).toEqual([
      {directory: 'workspace', entries: [entries[0], entries[2]]},
      {directory: 'workspace/reports', entries: [entries[1]]},
      {directory: 'workspace/reports/nested', entries: [entries[3]]},
      {directory: 'skills/demo', entries: [entries[4]]},
    ]);
  });

  it('returns no groups for an empty result', () => {
    expect(groupSearchResults([])).toEqual([]);
  });
});

describe('searchGroupLabel', () => {
  it('labels the roots separately', () => {
    expect(searchGroupLabel('')).toBe('文件');
    expect(searchGroupLabel('workspace')).toBe('工作区');
    expect(searchGroupLabel('workspace/reports')).toBe('工作区 / reports');
    expect(searchGroupLabel('skills/demo')).toBe('技能 / demo');
  });
});
