import {fileStorage} from '../../src/adapters/files/fileStorage';
import {readAppFile} from '../../src/features/extensions/appFiles';

jest.mock('../../src/adapters/files/fileStorage', () => ({
  fileStorage: {read: jest.fn()},
}));

describe('readAppFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes workspace paths through file storage', async () => {
    jest.mocked(fileStorage.read).mockResolvedValue('工作区内容');

    await expect(readAppFile('workspace/notes.md')).resolves.toBe('工作区内容');
    expect(fileStorage.read).toHaveBeenCalledWith('workspace/notes.md');
  });

  it('reads any real file under skills/', async () => {
    jest.mocked(fileStorage.read).mockResolvedValue('# 笔记');

    await expect(readAppFile('skills/notes/refs/a.md')).resolves.toBe('# 笔记');
    expect(fileStorage.read).toHaveBeenCalledWith('skills/notes/refs/a.md');
  });

  it('rejects unknown roots and directory targets', async () => {
    await expect(readAppFile('skills/notes')).resolves.toBeUndefined();
    await expect(readAppFile('other/a.md')).resolves.toBeUndefined();
    expect(fileStorage.read).not.toHaveBeenCalled();
  });
});
