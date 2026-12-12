import {INTERACTION_LIMITS as limits} from '../../config/appConfig';
import {
  observationSchema,
  type Observation,
  type PageAction,
} from './pageTools';

export type PageCommand = {version: number; action?: PageAction};

export function createPageBridge() {
  let version = Date.now();
  let receive: ((value: Observation) => void) | undefined;
  const read = (
    action: PageAction | undefined,
    signal: AbortSignal,
    post: (command: PageCommand) => void,
    onTimeout: () => void,
  ) =>
    new Promise<Observation>((resolve, reject) => {
      if (signal.aborted || receive) {
        reject(new Error('当前页面操作已取消或仍在进行。'));
        return;
      }

      const timer = setTimeout(() => {
        cleanup();
        onTimeout();
        reject(new Error('页面响应超时，请检查页面后重试。'));
      }, limits.timeoutMs);
      function cleanup() {
        clearTimeout(timer);
        receive = undefined;
        signal.removeEventListener('abort', cancel);
      }
      function cancel() {
        cleanup();
        reject(new Error('页面操作已取消。'));
      }
      signal.addEventListener('abort', cancel);
      receive = value => {
        cleanup();
        resolve(value);
      };
      post({version: ++version, action});
    });

  function message(raw: string) {
    if (raw.length > limits.maxMessage) return;
    if (raw === '"ready"') return 'ready';
    if (raw === '"takeover"') return 'takeover';
    if (!receive) return;
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = observationSchema.safeParse(data);
    if (parsed.success && parsed.data.version === version) receive(parsed.data);
  }

  return {read, message};
}
