import {Easing} from 'react-native-reanimated';

/**
 * 设计令牌（design tokens）
 *
 * 所有颜色、间距、圆角、字号、控件尺寸都从这里取值，页面与组件不应再写死
 * 数值。改动视觉规范时只需要改这一个文件，浅色 / 深色主题同步生效。
 */

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentSoft: string;
  marks: Record<'yellow' | 'green' | 'blue' | 'red' | 'purple', string>;
  accentBorder: string;
  onAccent: string;
  userBubble: string;
  userBubbleText: string;
  /** 输入框未聚焦 / 聚焦时的底色，深色主题下聚焦必须比未聚焦更亮。 */
  field: string;
  fieldFocused: string;
  /**
   * 禁用态实心控件（例如发送按钮）的底色。
   *
   * 用强调色的低透明度，保证在 field 与 fieldFocused 两种底色上都能看出轮廓；
   * 不能用 surfaceMuted，它在浅色下与 field 同为 #ECECF1。
   */
  controlDisabled: string;
  /** 浮层阴影颜色，深色主题下不能用文字色（会变成白色光晕）。 */
  shadow: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  htmlPreviewCanvas: string;
  codeBackground: string;
  codeText: string;
  citation: string;
  overlay: string;
}

/** 解析后的主题（只保留 light / dark）；用户偏好见 domain/settings 的 ThemeMode。 */
export type ResolvedThemeMode = 'light' | 'dark';

export interface Theme {
  mode: ResolvedThemeMode;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  iconSize: typeof iconSize;
  controlSize: typeof controlSize;
}

/** 8pt 栅格：页面与组件只用这些间距。 */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  huge: 40,
};

/** 圆角层级：输入框 md、卡片 lg、弹层 xl、气泡 pill 系。 */
export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 26,
  pill: 999,
};

/** 字号阶梯：最多四档正文 + 三档标题，避免出现 12.5 / 13.5 这类临时值。 */
export const typography = {
  overline: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  caption: {fontSize: 11, lineHeight: 16},
  footnote: {fontSize: 12, lineHeight: 18},
  label: {fontSize: 13, lineHeight: 18, fontWeight: '500'},
  body: {fontSize: 15, lineHeight: 23},
  title: {fontSize: 17, lineHeight: 24, fontWeight: '600'},
  headline: {fontSize: 20, lineHeight: 28, fontWeight: '700'},
} as const;

/**
 * 图标尺寸：与字号阶梯一一对应。
 *
 * `hero` 用于空状态插画等非控件场景，不参与按钮 / 列表的图标选型（那些保持
 * sm–xl）。
 */
export const iconSize = {
  sm: 16,
  md: 18,
  lg: 20,
  xl: 24,
  hero: 44,
};

/** 触控区域与可见轮廓独立。 */
export const controlSize = {
  touch: 48,
  compactCircle: 34,
  /** 阅读页窄屏悬浮按钮的可见圆底；触控区域仍由外层 48 承担。 */
  floatingCircle: 32,
};

/**
 * 动效令牌：时长（毫秒）与缓动曲线，配合 `react-native-reanimated` 使用。
 *
 * 进入和退出都用 ease-out；退出比进入短，避免收尾时让人等。`quick` 用于按压
 * 反馈和箭头这类即时状态切换。
 */
export const motion = {
  duration: {
    quick: 120,
    enter: 200,
    exit: 150,
  },
  /** cubic-bezier(0.23, 1, 0.32, 1)：起步比默认缓动更果断。 */
  easeOut: Easing.bezier(0.23, 1, 0.32, 1),
} as const;

/** 页面内容最大宽度：Web 宽屏下保持可读的阅读宽度。 */
export const layout = {
  contentMaxWidth: 760,
  dialogMaxWidth: 400,
  menuWidth: 224,
};

const htmlPreviewCanvas = '#FFFFFF';

export const lightColors: ThemeColors = {
  background: '#F4F4F7',
  surface: '#FFFFFF',
  surfaceMuted: '#ECECF1',
  border: '#E3E3E9',
  borderStrong: '#C9CAD3',
  text: '#0C1424',
  textSecondary: '#4A5B72',
  textTertiary: '#5D6D82',
  accent: '#3D57DB',
  accentSoft: '#E9EEFF',
  marks: {
    yellow: '#FFE999',
    green: '#BCEECC',
    blue: '#C4E2FF',
    red: '#FFC9C5',
    purple: '#E6D1FF',
  },
  accentBorder: '#C3D0FF',
  onAccent: '#FFFFFF',
  userBubble: '#E3EAFF',
  userBubbleText: '#12224A',
  field: '#ECECF1',
  fieldFocused: '#FFFFFF',
  controlDisabled: 'rgba(61, 87, 219, 0.22)',
  shadow: 'rgba(12, 20, 36, 0.18)',
  danger: '#D92D20',
  dangerSoft: '#FEECEB',
  warning: '#B54708',
  htmlPreviewCanvas,
  codeBackground: '#F0F4F9',
  codeText: '#111A2C',
  citation: '#3D57DB',
  overlay: 'rgba(12, 20, 36, 0.45)',
};

export const darkColors: ThemeColors = {
  background: '#101014',
  surface: '#1B1B21',
  surfaceMuted: '#27272F',
  border: '#32323B',
  borderStrong: '#494956',
  text: '#EAF0FA',
  textSecondary: '#9BACBF',
  textTertiary: '#899AB0',
  accent: '#7089FF',
  accentSoft: '#1B2742',
  marks: {
    yellow: '#705616',
    green: '#205638',
    blue: '#234C79',
    red: '#77363B',
    purple: '#583C7C',
  },
  accentBorder: '#2C3C63',
  onAccent: '#090D14',
  userBubble: '#1D2B4B',
  userBubbleText: '#DCE6FF',
  field: '#27272F',
  fieldFocused: '#2E2E38',
  controlDisabled: 'rgba(112, 137, 255, 0.22)',
  shadow: 'rgba(0, 0, 0, 0.6)',
  danger: '#F97066',
  dangerSoft: '#2A1517',
  warning: '#FDB022',
  htmlPreviewCanvas,
  codeBackground: '#0C131C',
  codeText: '#D7E2F2',
  citation: '#93A7FF',
  overlay: 'rgba(0, 0, 0, 0.62)',
};
