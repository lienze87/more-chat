import {CHAT_LIMITS} from '../config/appConfig';

export function truncate(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength).trimEnd()}…`;
}

/** Rough preview for conversation rows; strips the most common markdown noise. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~>`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 一周内的相对时间；超过一周返回 undefined，由调用方决定日期格式。 */
export function relativeTimeLabel(diffMs: number): string | undefined {
  if (diffMs < MINUTE) return '刚刚';
  if (diffMs < HOUR) return `${Math.floor(diffMs / MINUTE)} 分钟前`;
  if (diffMs < DAY) return `${Math.floor(diffMs / HOUR)} 小时前`;
  if (diffMs < 2 * DAY) return '昨天';
  if (diffMs < 7 * DAY) return `${Math.floor(diffMs / DAY)} 天前`;
  return undefined;
}

export function formatRelativeTime(
  timestamp: number,
  now: number = Date.now(),
): string {
  const label = relativeTimeLabel(Math.max(0, now - timestamp));
  if (label) return label;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDuration(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes} 分钟` : `${minutes} 分 ${seconds} 秒`;
}

/** 首轮消息的兜底标题：折叠空白后按标题上限截断，不补省略号（省略交给展示层）。 */
export function fallbackTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return (
    normalized.slice(0, CHAT_LIMITS.maxTitleInputLength).trimEnd() || '新对话'
  );
}
