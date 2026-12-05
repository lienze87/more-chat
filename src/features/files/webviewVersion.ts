/**
 * 从 WebView 的 User-Agent 提取 Chromium 主版本。
 *
 * Android System WebView 的 UA 里带 `Chrome/<major>...`；iOS WKWebView
 * 不带该字段，调用方需要单独处理。
 */
export function parseChromiumMajor(userAgent: string): number | null {
  const match = /(?:Chrome|Chromium)\/(\d+)/i.exec(userAgent);
  if (!match) {
    return null;
  }
  const major = Number.parseInt(match[1], 10);
  return Number.isFinite(major) ? major : null;
}
