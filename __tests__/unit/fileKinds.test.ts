import {
  mimeTypeForKind,
  previewKind,
  supportsTextMode,
} from '../../src/features/files/fileKinds';

describe('previewKind', () => {
  it.each([
    ['workspace/notes.md', 'markdown'],
    ['workspace/NOTES.MARKDOWN', 'markdown'],
    ['workspace/demo.html', 'html'],
    ['workspace/demo.htm', 'html'],
    ['workspace/page.xhtml', 'html'],
    ['workspace/data.json', 'json'],
    ['workspace/config.yaml', 'yaml'],
    ['workspace/config.yml', 'yaml'],
    ['workspace/image.png', 'image'],
    ['workspace/image.JPEG', 'image'],
    ['workspace/log.txt', 'text'],
    ['workspace/events.jsonl', 'text'],
    ['workspace/no-extension', 'text'],
  ] as const)('classifies %s as %s', (path, expected) => {
    expect(previewKind(path)).toBe(expected);
  });
});

describe('supportsTextMode', () => {
  it.each([
    ['markdown', true],
    ['html', true],
    ['json', true],
    ['yaml', true],
    ['text', false],
    ['image', false],
  ] as const)('reports %s as %s', (kind, expected) => {
    expect(supportsTextMode(kind)).toBe(expected);
  });
});

describe('mimeTypeForKind', () => {
  it('returns the MIME used by share and download', () => {
    expect(mimeTypeForKind('markdown', 'workspace/a.md')).toBe('text/markdown');
    expect(mimeTypeForKind('html', 'workspace/a.html')).toBe('text/html');
    expect(mimeTypeForKind('json', 'workspace/a.json')).toBe(
      'application/json',
    );
    expect(mimeTypeForKind('yaml', 'workspace/a.yaml')).toBe(
      'application/yaml',
    );
    expect(mimeTypeForKind('text', 'workspace/a.txt')).toBe('text/plain');
    expect(mimeTypeForKind('image', 'workspace/a.png')).toBe('image/png');
    expect(mimeTypeForKind('image', 'workspace/a.webp')).toBe('image/webp');
  });
});
