import {STREAM_DISPLAY as config} from '../../config/appConfig';

export interface StreamRun {
  start: number;
  end: number;
  born: number;
}

export function createCursor() {
  return {
    end: 0,
    rate: config.charactersPerSecond * 0.4,
    credit: 0,
    waiting: false,
    runs: [] as StreamRun[],
  };
}

const letter =
  /(?:\p{Regional_Indicator}{2}|.)(?:[\p{M}\uFE0F\p{Emoji_Modifier}]|\u200D.)*/suy;
const word =
  /[a-zA-Z]+(?:['’-][a-zA-Z]+)*|[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}][，。！？、；：”’）】》…]*/uy;

export function advance(
  cursor: ReturnType<typeof createCursor>,
  text: string,
  byLetter: (index: number) => boolean,
  now: number,
  elapsedMs: number,
  remainingMs?: number,
) {
  const backlog = text.length - cursor.end;
  const dt = elapsedMs / 1000;
  const target = Math.max(
    config.charactersPerSecond * 0.4,
    backlog / config.bufferSeconds,
  );
  cursor.rate += (target - cursor.rate) * Math.min(1, dt * config.responseRate);
  const step =
    remainingMs === undefined
      ? 0
      : (backlog * elapsedMs) / (Math.max(0, remainingMs) + elapsedMs || 1);
  cursor.credit += Math.max(cursor.rate * dt, step);
  if (remainingMs !== undefined && remainingMs <= 0) {
    cursor.end = text.length;
    cursor.runs = [];
    cursor.credit = 0;
    cursor.waiting = false;
    return;
  }

  cursor.runs = cursor.runs.filter(run => now - run.born < config.fadeMs);
  cursor.waiting = false;
  const start = cursor.end;
  while (cursor.end < text.length && cursor.credit >= 1) {
    word.lastIndex = letter.lastIndex = cursor.end;
    const token = !byLetter(cursor.end) && word.exec(text)?.[0];
    if (
      token &&
      remainingMs === undefined &&
      word.lastIndex === text.length &&
      /^[a-z]/i.test(token)
    ) {
      cursor.waiting = true;
      cursor.credit = Math.min(cursor.credit, token.length);
      break;
    }
    const unit = token || letter.exec(text)![0];
    if (unit.length > cursor.credit) break;
    cursor.end += unit.length;
    cursor.credit -= unit.length;
  }
  if (cursor.end > start) cursor.runs.push({start, end: cursor.end, born: now});
  if (cursor.end === text.length) cursor.credit = 0;
}
