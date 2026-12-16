import React from 'react';
import {Keyboard, StyleSheet, View} from 'react-native';
import type {useReader} from '../../hooks/useReader';
import type {IconName} from '../../primitives/Icon';
import {IconButton} from '../../primitives/IconButton';
import {PageHeader} from '../../primitives/Screen';
import {showToast} from '../../primitives/toastStore';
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
  ask,
}: {
  reader: ReturnType<typeof useReader>;
  ask?: (question: string) => void;
}) {
  const {doc, wide} = reader;
  if (!doc) return null;
  const actions = <ReaderActions reader={reader} ask={ask} />;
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
      <ReaderActions reader={reader} ask={ask} floating />
    </View>
  );
}

export function ReaderActions({
  reader,
  ask,
  floating = false,
}: {
  reader: ReturnType<typeof useReader>;
  ask?: (question: string) => void;
  /** 悬浮圆钮：窄屏阅读导航和独立预览共用，宽屏顶栏用普通图标。 */
  floating?: boolean;
}) {
  const {spacing, iconSize} = useTheme();
  const {preview, ready, selection} = reader;
  const items: {
    key: string;
    name: IconName;
    label: string;
    testID?: string;
    disabled?: boolean;
    onPress: () => void;
  }[] = [
    ...(!preview
      ? [
          {
            key: 'translate',
            name: 'translate' as const,
            label:
              selection && !ask ? '翻译暂不可用，正在处理请求' : '翻译选文',
            testID: 'reader-翻译',
            disabled: !!selection && !ask,
            onPress: () => {
              if (!selection) {
                showToast('请先选中要翻译的内容');
                return;
              }
              ask?.('翻译这段选文。');
            },
          },
        ]
      : []),
    {
      key: 'marks',
      name: 'annotations',
      label: selection ? '添加标注' : '查看标注',
      testID: 'reader-marks',
      onPress: () => {
        Keyboard.dismiss();
        if (selection) reader.mark('note');
        else reader.setSheet({});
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
            disabled={!ready || item.disabled}
            onPress={item.onPress}
          />
        ) : (
          <IconButton
            key={item.key}
            name={item.name}
            accessibilityLabel={item.label}
            testID={item.testID}
            tone="primary"
            disabled={!ready || item.disabled}
            onPress={item.onPress}
            iconSize={iconSize.lg}
          />
        ),
      )}
    </View>
  );
}
