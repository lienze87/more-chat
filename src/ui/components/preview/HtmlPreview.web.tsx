import React from 'react';
import {View} from 'react-native';
import {useTheme} from '../../theme/ThemeProvider';
import type {HtmlPreviewProps} from './HtmlPreview.types';

/** Web 端用 sandbox iframe 执行 HTML；不共享应用 origin。 */
export function HtmlPreview({content, reloadToken = 0}: HtmlPreviewProps) {
  const {colors} = useTheme();

  return (
    <View style={{flex: 1, backgroundColor: colors.htmlPreviewCanvas}}>
      <iframe
        key={reloadToken}
        title="HTML 预览"
        srcDoc={content}
        sandbox="allow-scripts allow-forms allow-modals allow-popups"
        referrerPolicy="no-referrer"
        style={{
          border: 'none',
          width: '100%',
          height: '100%',
          backgroundColor: colors.htmlPreviewCanvas,
        }}
      />
    </View>
  );
}
