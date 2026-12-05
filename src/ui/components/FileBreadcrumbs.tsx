import React from 'react';
import {Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {WORKSPACE_ROOT} from '../../config/appConfig';
import {useTheme} from '../theme/ThemeProvider';
import {AppText} from '../primitives/AppText';
import {Icon} from '../primitives/Icon';
import {webPointer} from '../primitives/interaction';

export interface FileBreadcrumbsProps {
  path: string;
  onNavigate: (path: string) => void;
}

export function FileBreadcrumbs({path, onNavigate}: FileBreadcrumbsProps) {
  const theme = useTheme();
  const {spacing} = theme;
  const segments = path.split('/').filter(Boolean);
  const crumbs = segments.map((name, index) => ({
    label: index === 0 ? '工作区' : name,
    path: segments.slice(0, index + 1).join('/'),
  }));
  if (!crumbs.length) {
    crumbs.push({label: '工作区', path: WORKSPACE_ROOT});
  }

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
