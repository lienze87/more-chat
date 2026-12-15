import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import {formatDuration} from '../../utils/text';
import {AppText} from '../primitives/AppText';
import {useTheme} from '../theme/ThemeProvider';
import {fadingText, useStreamText} from './StreamText';
import {CollapsibleCard} from './CollapsibleCard';

interface ThinkingBlockProps {
  text: string;
  streaming: boolean;
  /** 思考开始的绝对时间。 */
  startedAt: number;
  /** 思考结束的绝对时间；仍在生成时为空。 */
  endedAt?: number;
  /** 由外层容器提供底色与分割线时使用无卡片样式。 */
  flush?: boolean;
}

function ThinkingText({
  text,
  streaming,
}: Pick<ThinkingBlockProps, 'text' | 'streaming'>) {
  const {colors} = useTheme();
  const [initial] = useState(text);
  const tail = text.startsWith(initial) ? text.slice(initial.length) : '';
  const frame = useStreamText(tail, streaming, false);
  return (
    <AppText variant="footnote" tone="secondary">
      {frame ? (
        <>
          {initial}
          {fadingText(
            tail.slice(0, frame.end),
            0,
            colors.textSecondary,
            frame.runs,
            frame.now,
          )}
        </>
      ) : (
        text
      )}
    </AppText>
  );
}

/** 深度思考过程：按需展开，流式期间实时刷新耗时。 */
export function ThinkingBlock({
  text,
  streaming,
  startedAt,
  endedAt,
  flush = false,
}: ThinkingBlockProps) {
  const {spacing} = useTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!streaming) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [streaming]);

  const elapsedMs = Math.max(
    0,
    (streaming ? now : (endedAt ?? now)) - startedAt,
  );
  const label = `${streaming ? '正在思考' : '已思考'}${
    streaming || endedAt !== undefined
      ? `（用时 ${formatDuration(elapsedMs)}）`
      : ''
  }`;
  return (
    <CollapsibleCard icon="spark" label={label} flush={flush}>
      <View style={{paddingHorizontal: spacing.md, paddingBottom: spacing.md}}>
        <ThinkingText text={text} streaming={streaming} />
      </View>
    </CollapsibleCard>
  );
}
