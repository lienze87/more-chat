import React from 'react';
import {Keyboard, StyleSheet, View} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import type {IconName} from '../../primitives/Icon';
import {IconButton} from '../../primitives/IconButton';
import {PageHeader} from '../../primitives/Screen';
import {useTheme} from '../../theme/ThemeProvider';

/** 窄屏悬浮操作：32 的描边圆只做视觉，触控仍由外层 48 的图标按钮承担。 */
export function FloatingButton({
  name,
  accessibilityLabel,
  testID,
  disabled,
  onPress,
}: {
  name: IconName;
  accessibilityLabel: string;
  testID?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const {colors, spacing, radius, controlSize} = useTheme();
  return (
    <View
      style={{
        width: controlSize.touch,
        height: controlSize.touch,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: controlSize.floatingCircle,
          height: controlSize.floatingCircle,
          borderRadius: radius.pill,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.borderStrong,
          backgroundColor: colors.surface,
          boxShadow: `0 1px ${spacing.xs}px ${colors.shadow}`,
        }}
      />
      <IconButton
        name={name}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        tone="primary"
        disabled={disabled}
        onPress={onPress}
        iconSize={16}
      />
    </View>
  );
}

export function ReaderNavigation({
  reader,
}: {
  reader: ReturnType<typeof useReader>;
}) {
  const {doc, wide} = reader;
  if (!doc) return null;
  const actions = <ReaderActions reader={reader} />;
  if (wide)
    return (
      <PageHeader title={doc.title} onBack={reader.close} trailing={actions} />
    );
  return (
    <View
      testID="reader-navigation"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <FloatingButton
        name="close"
        accessibilityLabel="退出阅读"
        testID="page-back"
        onPress={reader.close}
      />
      <ReaderActions reader={reader} floating />
    </View>
  );
}

export function ReaderActions({
  reader,
  floating = false,
}: {
  reader: ReturnType<typeof useReader>;
  /** 悬浮圆钮：窄屏阅读导航和独立预览共用，宽屏顶栏用普通图标。 */
  floating?: boolean;
}) {
  const {spacing, iconSize} = useTheme();
  const {ready} = reader;
  const items: {
    key: string;
    name: IconName;
    label: string;
    testID?: string;
    onPress: () => void;
  }[] = [
    {
      key: 'marks',
      name: 'annotations',
      label: '查看标注',
      testID: 'reader-marks',
      onPress: () => {
        Keyboard.dismiss();
        reader.setSheet({});
      },
    },
    {
      key: 'contents',
      name: 'contents',
      label: '文章目录',
      testID: ready ? 'reader-contents' : undefined,
      onPress: reader.openContents,
    },
  ];
  return (
    <View style={{flexDirection: 'row', alignItems: 'center', gap: spacing.sm}}>
      {items.map(item =>
        floating ? (
          <FloatingButton
            key={item.key}
            name={item.name}
            accessibilityLabel={item.label}
            testID={item.testID}
            disabled={!ready}
            onPress={item.onPress}
          />
        ) : (
          <IconButton
            key={item.key}
            name={item.name}
            accessibilityLabel={item.label}
            testID={item.testID}
            tone="primary"
            disabled={!ready}
            onPress={item.onPress}
            iconSize={iconSize.lg}
          />
        ),
      )}
    </View>
  );
}
