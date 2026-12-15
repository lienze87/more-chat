import type {
  ReaderData,
  ReaderEvent,
  ReaderCommand,
} from '../../../src/ui/components/reading/readerProtocol';

const payload = document.getElementById('reader-data')!;
export const data: ReaderData = JSON.parse(payload.textContent!);
payload.remove();

export function emit(event: ReaderEvent) {
  const message = JSON.stringify({...event, revision: data.revision});
  const native = (
    window as Window & {
      ReactNativeWebView?: {postMessage(message: string): void};
    }
  ).ReactNativeWebView;
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- WebView 原生桥只接受字符串。
  if (native) native.postMessage(message);
  else parent.postMessage(message, '*');
}

export function listen(receive: (command: ReaderCommand) => void) {
  function handle(event: Event) {
    if (!(event instanceof MessageEvent) || typeof event.data !== 'string')
      return;
    let command: ReaderCommand & {revision: string};
    try {
      command = JSON.parse(event.data);
    } catch {
      return;
    }
    if (command?.revision === data.revision) receive(command);
  }
  window.addEventListener('message', handle);
  document.addEventListener('message', handle);
}
