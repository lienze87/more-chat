import React from 'react';
import {Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {APP_ROOT, SKILLS_ROOT, WORKSPACE_ROOT} from '../../config/appConfig';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';

export interface FileBreadcrumbsProps {
  path: string;
  onNavigate: (path: string) => void;
}

const rootLabels: Record<string, string> = {
  [WORKSPACE_ROOT]: '工作区',
  [SKILLS_ROOT]: '技能',
};

export function FileBreadcrumbs({path, onNavigate}: FileBreadcrumbsProps) {
  const theme = useTheme();
  const {spacing} = theme;
  // 应用根目录本身不是一段路径，否则会出现重复的 `.` 面包屑。
  const segments = path === APP_ROOT ? [] : path.split('/').filter(Boolean);
  const crumbs = [
    {label: '文件', path: APP_ROOT},
    ...segments.map((name, index) => ({
      label: index === 0 ? (rootLabels[name] ?? name) : name,
      path: segments.slice(0, index + 1).join('/'),
    })),
  ];

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          gap: spacing.xs,
        }}
      >
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <React.Fragment key={crumb.path}>
              {index > 0 ? (
                <Icon
                  name="chevronRight"
                  size={theme.iconSize.sm}
                  tone="tertiary"
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  current ? `当前文件夹 ${crumb.label}` : `返回 ${crumb.label}`
                }
                accessibilityState={{disabled: current}}
                disabled={current}
                onPress={() => onNavigate(crumb.path)}
                style={({pressed}) => [
                  styles.crumb,
                  webPointer,
                  {
                    minWidth: theme.controlSize.touch,
                    minHeight: theme.controlSize.touch,
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  tone={current ? 'primary' : 'secondary'}
                  style={{fontWeight: current ? '600' : '500'}}
                >
                  {crumb.label}
                </AppText>
              </Pressable>
            </React.Fragment>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  crumb: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
