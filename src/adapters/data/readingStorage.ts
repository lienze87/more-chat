import {SQLiteStorage} from 'expo-sqlite/kv-store';

const database = new SQLiteStorage('reading.db');
export const readingStorage = {
  update: (key: string, change: (value: string | null) => string) =>
    database.setItemAsync(key, change),
  keys: () => database.getAllKeysAsync(),
  get: (key: string) => database.getItemAsync(key),
  set: (key: string, value: string) => database.setItemAsync(key, value),
};
