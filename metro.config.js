const {getDefaultConfig} = require('expo/metro-config');

// WebView 和 iframe 共用同一个内联页面，直接运行 Expo 也要先生成它。
require('node:child_process').execFileSync(
  process.execPath,
  [require.resolve('./reader-web/build.mjs')],
  {stdio: 'inherit'},
);

/**
 * Metro configuration
 * https://docs.expo.dev/guides/customizing-metro/
 *
 * @type {import('expo/metro-config').MetroConfig}
 */
const config = getDefaultConfig(__dirname);

module.exports = config;
