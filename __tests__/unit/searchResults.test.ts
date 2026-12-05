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
];

describe('relativeDirectory', () => {
  it('returns the path below the workspace root', () => {
    expect(relativeDirectory('workspace/a.md')).toBe('');
    expect(relativeDirectory('workspace/reports/weekly.md')).toBe('reports');
    expect(relativeDirectory('workspace/reports/nested/notes.txt')).toBe(
      'reports/nested',
    );
  });

  it('treats paths outside the workspace as the root group', () => {
    expect(relativeDirectory('skills/demo/SKILL.md')).toBe('');
  });
});

describe('groupSearchResults', () => {
  it('groups by directory and keeps the incoming order', () => {
    expect(groupSearchResults(entries)).toEqual([
      {directory: '', entries: [entries[0], entries[2]]},
      {directory: 'reports', entries: [entries[1]]},
      {directory: 'reports/nested', entries: [entries[3]]},
    ]);
  });

  it('returns no groups for an empty result', () => {
    expect(groupSearchResults([])).toEqual([]);
  });
});

describe('searchGroupLabel', () => {
  it('prefixes subdirectories with the workspace root', () => {
    expect(searchGroupLabel('')).toBe('工作区');
    expect(searchGroupLabel('reports/nested')).toBe('工作区 / reports/nested');
  });
});
