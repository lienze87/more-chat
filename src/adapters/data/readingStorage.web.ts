import {createStore, get, keys, set} from 'idb-keyval';

const database = createStore('morechat-reading', 'snapshots');
export const readingStorage = {
  keys: () => keys<string>(database),
  get: (key: string) => get<string>(key, database),
  set: (key: string, value: string) => set(key, value, database),
};
