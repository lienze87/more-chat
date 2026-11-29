export interface LogStorage {
  names(): Promise<string[]>;
  read(name: string): Promise<string | undefined>;
  append(name: string, line: string): Promise<void>;
  remove(name: string): Promise<void>;
  claimWriter(): Promise<boolean>;
}
