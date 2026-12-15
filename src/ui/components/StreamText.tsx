import React, {useEffect, useRef, useState} from 'react';
import {Platform, Text} from 'react-native';
import {useReducedMotion} from 'react-native-reanimated';
import {STREAM_DISPLAY as config} from '../../config/appConfig';
import {advance, createCursor, type StreamRun} from './streamDisplay';

const character = () => true;

export function useStreamText(
  text: string,
  streaming: boolean,
  finish: boolean,
  byLetter: (index: number) => boolean = character,
) {
  const reduced = useReducedMotion();
  const progress = useRef({
    ...createCursor(),
    end: streaming ? 0 : text.length,
  });
  const [frame, setFrame] = useState({
    end: streaming ? 0 : text.length,
    runs: [] as StreamRun[],
    now: 0,
  });
  const lastFrame = useRef<number | undefined>(undefined);
  const deadline = useRef<number | undefined>(undefined);
  const active = !reduced && (streaming || finish);

  useEffect(() => {
    const cursor = progress.current;
    if (!active || cursor.end > text.length) {
      Object.assign(cursor, createCursor(), {end: text.length});
      deadline.current = undefined;
      lastFrame.current = undefined;
      if (active) {
        const reset = requestAnimationFrame(() =>
          setFrame({end: text.length, runs: [], now: 0}),
        );
        return () => cancelAnimationFrame(reset);
      }
      return;
    }
    if (streaming) deadline.current = undefined;
    if (cursor.end === text.length && !cursor.runs.length) return;
    lastFrame.current ??= performance.now();
    if (!streaming) deadline.current ??= performance.now() + config.finishMs;
    let id: number;
    const tick = () => {
      const now = performance.now();
      advance(
        cursor,
        text,
        byLetter,
        now,
        now - (lastFrame.current ?? now),
        deadline.current === undefined ? undefined : deadline.current - now,
      );
      lastFrame.current = now;
      setFrame({end: cursor.end, runs: cursor.runs, now});
      if ((!cursor.waiting && cursor.end < text.length) || cursor.runs.length)
        id = requestAnimationFrame(tick);
      else lastFrame.current = undefined;
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [active, streaming, text, byLetter]);

  return active && (frame.end < text.length || frame.runs.length)
    ? frame
    : undefined;
}

export function fadingText(
  text: string,
  offset: number,
  color: string,
  runs: StreamRun[],
  now: number,
) {
  const parts: React.ReactNode[] = [];
  let index = 0;
  for (const run of runs) {
    if (run.end <= offset || run.start >= offset + text.length) continue;
    const start = Math.max(0, run.start - offset);
    if (start > index) parts.push(text.slice(index, start));
    const age = (now - run.born) / config.fadeMs;
    const opacity = 1 - (1 - age) ** 3;
    const blur = config.blurEm * Math.max(0, 1 - age / 0.6);
    const style =
      Platform.OS === 'web'
        ? {opacity, ...(blur ? {filter: `blur(${blur}em)`} : {})}
        : {
            color:
              color +
              Math.round(opacity * 255)
                .toString(16)
                .padStart(2, '0'),
          };
    index = run.end - offset;
    parts.push(
      <Text key={run.start} style={style}>
        {text.slice(start, index)}
      </Text>,
    );
  }
  return parts.length ? parts : text;
}
