import {clear, createStore, del, get, keys, update} from 'idb-keyval';
import {CONVERSATION_LOG} from '../../../config/appConfig';
import type {LogStorage} from './storageTypes';

const storage = createStore(CONVERSATION_LOG.storageName, 'segments');

export const logStorage: LogStorage = {
  names: () => keys<string>(storage),
  read: name => get<string>(name, storage),
  append: (name, line) =>
    update<string>(name, current => (current ?? '') + line, storage),
  remove: name => del(name, storage),
  clear: () => clear(storage),
  async claimWriter() {
    const locks = globalThis.navigator?.locks;
    if (!locks) return false;
    return new Promise((resolve, reject) => {
      void locks
        .request(CONVERSATION_LOG.storageName, {ifAvailable: true}, lock => {
          resolve(Boolean(lock));
          // The browser releases the lock when this page is destroyed.
          if (lock) return new Promise<void>(() => {});
        })
        .catch(reject);
    });
  },
};
