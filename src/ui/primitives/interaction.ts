import {Platform, type TextStyle} from 'react-native';

/**
 * Web 端补充的交互样式。
 *
 * `react-native-web` 不会给 Pressable 自动加 `cursor: pointer`，桌面浏览器里
 * 可点击区域缺少指针反馈；这里集中处理，原生端返回 undefined。
 */
export const webPointer =
  Platform.OS === 'web'
    ? ({
        cursor: 'pointer',
        // 避免桌面端长按选中文字，与原生触感保持一致。
        userSelect: 'none',
      } as const)
    : undefined;

/**
 * 输入框在 Web 上的焦点环。
 *
 * Chrome 会给聚焦的 input / textarea 画 `outline: auto` 的黑色方框，在胶囊
 * 输入框里表现为切断圆角的硬角黑框。焦点状态改由组件自身的主题色描边表达，
 * 这里关掉浏览器默认描边；原生端返回 undefined。
 *
 * `outlineStyle` 的 RN 类型不含 `none`，但 react-native-web 支持该值。
 */
export const webInputOutline =
  Platform.OS === 'web'
    ? ({outlineStyle: 'none'} as unknown as TextStyle)
    : undefined;
