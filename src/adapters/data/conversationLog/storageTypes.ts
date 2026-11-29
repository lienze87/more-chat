export interface LogStorage {
  names(): Promise<string[]>;
  read(name: string): Promise<string | undefined>;
  append(name: string, line: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** 一次性清空全部日志；优先使用平台级原子删除。 */
  clear(): Promise<void>;
  claimWriter(): Promise<boolean>;
}
