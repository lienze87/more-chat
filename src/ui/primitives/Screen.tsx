import React from 'react';
import {StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';
import {SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '../theme/ThemeProvider';
import {layout} from '../theme/tokens';
import {AppText} from './AppText';
import {IconButton} from './IconButton';

export interface ScreenProps {
  children: React.ReactNode;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  /** 页面底色；默认主题背景，聊天页使用与头部一致的表面色。 */
  background?: 'background' | 'surface';
}

const DEFAULT_EDGES: NonNullable<ScreenProps['edges']> = ['top'];

/** 页面根容器：统一背景色与安全区。 */
export function Screen({
  children,
  edges = DEFAULT_EDGES,
  background = 'background',
}: ScreenProps) {
  const theme = useTheme();
  const {top} = useSafeAreaInsets();
  return (
    <SafeAreaView
      edges={edges}
      style={[styles.flex, {backgroundColor: theme.colors[background]}]}
    >
      {top > 0 && edges.includes('top') ? (
        <View
          pointerEvents="none"
          style={[
            styles.topInset,
            {height: top, backgroundColor: theme.colors.surface},
          ]}
        />
      ) : null}
      {children}
    </SafeAreaView>
  );
}

/** 内容列：移动端占满，桌面浏览器限制最大宽度并居中，保证可读性。 */
export function ContentColumn({
  children,
  style,
  maxWidth = layout.contentMaxWidth,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  maxWidth?: number;
}) {
  return (
    <View style={[{width: '100%', maxWidth, alignSelf: 'center'}, style]}>
      {children}
    </View>
  );
}

export interface PageHeaderProps {
  title: string;
  onBack?: () => void;
  /** 左侧自定义槽位（例如品牌 Logo），与 `onBack` 二选一。 */
  leading?: React.ReactNode;
  /** 右侧操作槽位。 */
  trailing?: React.ReactNode;
}

/** 页面共用的头部：返回键、标题、右侧操作。 */
export function PageHeader({
  title,
  onBack,
  leading,
  trailing,
}: PageHeaderProps) {
  const theme = useTheme();
  const {colors, spacing, controlSize} = theme;
  const [actionsWidth, setActionsWidth] = React.useState<number>(
    controlSize.touch,
  );

  return (
    <View
      style={[
        styles.header,
        {
          borderBottomColor: colors.border,
          borderBottomWidth: StyleSheet.hairlineWidth,
          backgroundColor: colors.surface,
        },
      ]}
    >
      {/* 头部全宽铺底色，内部与内容列对齐，桌面端返回键不会飘到窗口边缘。 */}
      <ContentColumn>
        <View
          style={[
            styles.headerRow,
            {
              paddingHorizontal: spacing.xs,
              minHeight: controlSize.touch + 2 * spacing.xs,
              paddingVertical: spacing.xs,
            },
          ]}
        >
          <View
            style={{
              width: actionsWidth,
              minWidth: controlSize.touch,
              flexShrink: 1,
            }}
          >
            {onBack ? (
              <IconButton
                name="back"
                accessibilityLabel="返回"
                testID="page-back"
                tone="primary"
                size="md"
                onPress={onBack}
              />
            ) : (
              leading
            )}
          </View>

          <View style={[styles.titleColumn, styles.titleCenter]}>
            <AppText
              variant="title"
              numberOfLines={1}
              style={styles.centerText}
            >
              {title}
            </AppText>
          </View>

          <View
            onLayout={event => setActionsWidth(event.nativeEvent.layout.width)}
            style={{
              minWidth: controlSize.touch,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}
          >
            {trailing}
          </View>
        </View>
      </ContentColumn>
    </View>
  );
}

const styles = StyleSheet.create({
  topInset: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  flex: {
    flex: 1,
  },
  header: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleColumn: {
    flexShrink: 1,
    minWidth: 0,
  },
  titleCenter: {
    alignItems: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
});
