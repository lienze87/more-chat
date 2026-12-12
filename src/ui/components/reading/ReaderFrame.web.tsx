import React, {useEffect, useRef} from 'react';
import type {FrameProps} from './ReaderFrame';

export function ReaderFrame({html, send: sendRef, receive}: FrameProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    sendRef.current = message =>
      ref.current?.contentWindow?.postMessage(message, '*');
    function handle(event: MessageEvent) {
      if (
        event.source === ref.current?.contentWindow &&
        typeof event.data === 'string'
      )
        receive(event.data);
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [receive, sendRef]);
  return (
    <iframe
      ref={ref}
      title="阅读正文"
      sandbox="allow-scripts"
      srcDoc={html}
      style={{width: '100%', height: '100%', border: 0}}
    />
  );
}
