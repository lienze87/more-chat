import type {LogStorage} from '../src/adapters/data/conversationLog/storageTypes';

export function createLogStorageMock() {
  const files = new Map<string, string>();
  const logStorage = {
    names: jest.fn(async () => [...files.keys()]),
    read: jest.fn(async (name: string) => files.get(name)),
    append: jest.fn(async (name: string, line: string) => {
      files.set(name, (files.get(name) ?? '') + line);
    }),
    remove: jest.fn(async (name: string) => {
      files.delete(name);
    }),
    claimWriter: jest.fn(async () => true),
  } satisfies LogStorage;
  return {logStorage, files};
}
