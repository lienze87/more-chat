import {createStore, get, keys, set, update} from 'idb-keyval';

const database = createStore('morechat-reading', 'snapshots');
export const readingStorage = {
  update: (key: string, change: (value: string | null) => string) =>
    update<string>(key, value => change(value ?? null), database),
  keys: () => keys<string>(database),
  get: (key: string) => get<string>(key, database),
  set: (key: string, value: string) => set(key, value, database),
};
