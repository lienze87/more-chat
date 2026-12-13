import React, {useMemo, useState} from 'react';
import {Text, View, useWindowDimensions} from 'react-native';
import Viewer from 'react-native-webview';
import {mathMarkup} from '../../features/reading/math';
import {useTheme} from '../theme/ThemeProvider';

export function Formula({source}: {source: string}) {
  const {colors, typography} = useTheme();
  const {width, fontScale} = useWindowDimensions();
  const [size, setSize] = useState({width: 32, height: 24});
  const content = useMemo(() => {
    const math = mathMarkup(source);
    if (!math) return;
    return {
      html: `<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>body{margin:0;color:${colors.text};font-size:${typography.body.fontSize * fontScale}px}math{width:max-content;padding:2px}</style>${math}<script>const box=document.querySelector('math').getBoundingClientRect();window.ReactNativeWebView.postMessage(JSON.stringify([box.width,box.height]))</script>`,
    };
  }, [source, colors.text, fontScale, typography]);
  if (!content) return <Text>{source}</Text>;
  return (
    <View
      accessible
      accessibilityLabel={source}
      style={{height: size.height, width: Math.min(size.width, width * 0.75)}}
    >
      <Viewer
        originWhitelist={['*']}
        allowFileAccess={false}
        source={content}
        style={{backgroundColor: 'transparent'}}
        onMessage={event => {
          const [w, h] = JSON.parse(event.nativeEvent.data);
          if (w > 0 && h > 0)
            setSize({width: Math.ceil(w), height: Math.ceil(h)});
        }}
      />
    </View>
  );
}
