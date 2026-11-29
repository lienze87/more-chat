import {Directory, File, FileMode, Paths} from 'expo-file-system';
import {strToU8} from 'fflate';
import {CONVERSATION_LOG} from '../../../config/appConfig';
import type {LogStorage} from './storageTypes';

const directory = () =>
  new Directory(Paths.document, CONVERSATION_LOG.storageName);

export const logStorage: LogStorage = {
  async names() {
    const root = directory();
    return root.exists
      ? root
          .list()
          .filter((entry): entry is File => entry instanceof File)
          .map(file => file.name)
      : [];
  },
  async read(name) {
    const file = new File(directory(), name);
    return file.exists ? file.text() : undefined;
  },
  async append(name, line) {
    const root = directory();
    root.create({idempotent: true, intermediates: true});
    const file = new File(root, name);
    if (!file.exists) file.create();
    const handle = file.open(FileMode.Append);
    try {
      await handle.writeBytes(strToU8(line));
    } finally {
      handle.close();
    }
  },
  async remove(name) {
    const file = new File(directory(), name);
    if (file.exists) file.delete();
  },
  async clear() {
    const root = directory();
    if (root.exists) root.delete();
  },
  async claimWriter() {
    // Android and iOS use a single application runtime.
    return true;
  },
};
