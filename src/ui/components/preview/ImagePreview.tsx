import React, {useState} from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {AppText} from '../../primitives/AppText';
import {useTheme} from '../../theme/ThemeProvider';

export interface ImagePreviewProps {
  uri: string;
  name: string;
}

export function ImagePreview({uri, name}: ImagePreviewProps) {
  const {colors, spacing} = useTheme();
  const {bottom} = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const paddingBottom = bottom + spacing.md;
  const contentPadding = spacing.md;

  if (failed) {
    return (
      <View
        style={[
          styles.flex,
          styles.center,
          {
            backgroundColor: colors.background,
            padding: contentPadding,
            paddingBottom,
          },
        ]}
      >
        <AppText variant="body" tone="secondary">
          无法显示这张图片。
        </AppText>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.flex,
        styles.center,
        {
          backgroundColor: colors.background,
          padding: contentPadding,
          paddingBottom,
        },
      ]}
    >
      <Image
        source={{uri}}
        style={styles.image}
        resizeMode="contain"
        accessibilityLabel={name}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
