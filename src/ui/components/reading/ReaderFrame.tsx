import React, {useMemo, useRef} from 'react';
import WebViewBase, {type WebViewProps} from 'react-native-webview';

export interface FrameProps {
  html: string;
  send: React.RefObject<(message: string) => void>;
  receive: (data: string) => void;
}

const Viewer = WebViewBase as unknown as React.ComponentType<
  WebViewProps & {ref: React.RefObject<WebViewBase | null>}
>;

export function ReaderFrame({html, send: sendRef, receive}: FrameProps) {
  const ref = useRef<WebViewBase>(null);
  const source = useMemo(() => ({html}), [html]);
  return (
    <Viewer
      ref={ref}
      source={source}
      originWhitelist={['*']}
      allowFileAccess={false}
      menuItems={[]}
      onMessage={event => {
        sendRef.current = message => ref.current?.postMessage(message);
        receive(event.nativeEvent.data);
      }}
      testID="reading-document"
    />
  );
}
