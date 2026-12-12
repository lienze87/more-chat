import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, AppState, StyleSheet, View} from 'react-native';
import {ASK_USER_LIMITS} from '../../config/appConfig';
import type {ClientToolCall} from '../../domain/chat/types';
import {
  parseAskUserPrompt,
  parseAskUserResult,
  useAskUserStore,
  type AskUserAnswer,
  type AskUserPrompt,
  type AskUserResult,
} from '../../features/extensions/askUser';
import {
  BooleanOptions,
  ChoiceOptions,
  ScoreScale,
} from './AskUserAnswerControls';
import {AppText} from '../primitives/AppText';
import {Button} from '../primitives/Button';
import {Card} from '../primitives/Card';
import {Icon} from '../primitives/Icon';
import {TextField} from '../primitives/TextField';
import {useTheme} from '../theme/ThemeProvider';
import {ToolCard} from './ToolCard';

interface AskUserCardProps {
  call: ClientToolCall;
}

function AskUserCountdown({
  expiresAt,
  timeoutMs,
  paused,
  remainingMs,
}: {
  expiresAt: number;
  timeoutMs: number;
  paused: boolean;
  remainingMs: number;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (paused) {
      return;
    }
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [paused]);

  const totalSeconds = Math.ceil(timeoutMs / 1000);
  const remainingSeconds = paused
    ? Math.ceil(remainingMs / 1000)
    : Math.min(totalSeconds, Math.max(0, Math.ceil((expiresAt - now) / 1000)));

  return (
    <AppText variant="caption" tone="tertiary">
      {paused
        ? `${totalSeconds} 秒内未确认将自动继续 · 已暂停（剩余 ${remainingSeconds} 秒）`
        : remainingSeconds > 0
          ? `${totalSeconds} 秒内未确认将自动继续 · 剩余 ${remainingSeconds} 秒`
          : '时间到，正在继续…'}
    </AppText>
  );
}

/** score 与 boolean 的答案没有选项标签，这里把 value 还原成可读文案。 */
function answerValueLabel(
  prompt: AskUserPrompt,
  result: AskUserResult,
): string | null {
  if (result.value === undefined) {
    return null;
  }
  if (typeof result.value === 'boolean') {
    if (prompt.type === 'boolean') {
      return result.value ? prompt.yesLabel : prompt.noLabel;
    }
    return result.value ? '是' : '否';
  }
  if (prompt.type === 'score') {
    return `${result.value} / ${prompt.max}`;
  }
  return String(result.value);
}

/**
 * `ask_user` 的工具卡片：choice 选项、score 档位、boolean 判定。
 *
 * 待回答时先作答或在输入框补充，点“确定”后写入提问队列；回答后展示
 * 静态结果，历史回放仍然看得到当时选了什么。
 */
export function AskUserCard({call}: AskUserCardProps) {
  const theme = useTheme();
  const {colors, spacing} = theme;
  const prompt = useMemo(() => parseAskUserPrompt(call), [call]);
  const result = useMemo(() => parseAskUserResult(call.result), [call]);
  const pending = useAskUserStore(state => state.pending[call.id]);
  const [selected, setSelected] = useState<string[]>([]);
  const [value, setValue] = useState<number | boolean>();
  const [custom, setCustom] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    // 输入框聚焦会暂停计时，但卸载或应用退到后台时不一定触发 onBlur；
    // 这里在两种情况下恢复剩余计时，避免本轮一直等待。
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        useAskUserStore.getState().resume(call.id);
      }
    });
    return () => {
      subscription.remove();
      useAskUserStore.getState().resume(call.id);
    };
  }, [call.id]);

  if (!prompt) {
    return <ToolCard call={call} />;
  }

  const answer = (input: AskUserAnswer) => {
    if (sent) {
      return;
    }
    setSent(true);
    useAskUserStore.getState().submit(call.id, input);
  };

  if (result) {
    const timedOut = result.timedOut === true;
    const valueLabel = answerValueLabel(prompt, result);
    const labels = valueLabel === null ? result.selected : [valueLabel];
    return (
      <Card
        variant="accent"
        style={[styles.card, {gap: spacing.sm}]}
        accessibilityLabel={timedOut ? '问题等待超时' : '已回答的问题'}
      >
        <View style={[styles.header, {gap: spacing.xs}]}>
          <Icon
            name={timedOut ? 'timer' : 'checkmarkCircle'}
            size={theme.iconSize.sm}
            tone="accent"
          />
          <AppText variant="label" tone="accent">
            {prompt.header ?? (timedOut ? '等待超时' : '你的回答')}
          </AppText>
        </View>
        <AppText variant="body">{prompt.question}</AppText>
        {timedOut ? (
          <AppText variant="footnote" tone="secondary">
            {`用户未在 ${ASK_USER_LIMITS.timeoutMs / 1000} 秒内作答，已自动继续。`}
          </AppText>
        ) : (
          <View style={{gap: spacing.xs}}>
            {labels.map(label => (
              <View
                key={label}
                style={[
                  styles.answerPill,
                  {
                    borderColor: colors.accentBorder,
                    backgroundColor: colors.surface,
                    borderRadius: theme.radius.md,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                  },
                ]}
              >
                <Icon name="checkmark" size={12} tone="accent" />
                <AppText variant="footnote" style={styles.answerText}>
                  {label}
                </AppText>
              </View>
            ))}
            {result.custom ? (
              <AppText variant="footnote" tone="secondary">
                自定义回答：{result.custom}
              </AppText>
            ) : null}
          </View>
        )}
      </Card>
    );
  }

  if (call.status === 'failed') {
    return (
      <Card variant="danger" style={[styles.card, {gap: spacing.xs}]}>
        <AppText variant="label" tone="danger">
          未能完成提问
        </AppText>
        <AppText variant="footnote" tone="secondary">
          {call.error || '本轮已停止，请重新发送消息。'}
        </AppText>
      </Card>
    );
  }

  if (call.status === 'completed') {
    // 回答已经结束但结果无法解析时退回通用工具卡片。
    return <ToolCard call={call} />;
  }

  const waiting = !pending;
  const canAnswer = pending !== undefined && !sent;
  // score 与 boolean 的答案是有限取值，自由输入没有意义，只给 choice 保留。
  const allowsCustom = prompt.type === 'choice';
  const customAnswer = allowsCustom ? custom.trim() : '';
  const decided =
    prompt.type === 'choice' ? selected.length > 0 : value !== undefined;
  const canSubmit = canAnswer && (decided || customAnswer.length > 0);

  const choose = (label: string) => {
    if (!canAnswer) {
      return;
    }
    setSelected(current =>
      prompt.type === 'choice' && prompt.multiSelect
        ? current.includes(label)
          ? current.filter(item => item !== label)
          : [...current, label]
        : [label],
    );
  };

  const confirm = () => {
    if (!canSubmit) {
      return;
    }
    answer({
      selected: prompt.type === 'choice' ? selected : [],
      ...(value === undefined ? {} : {value}),
      ...(customAnswer ? {custom: customAnswer} : {}),
    });
  };

  return (
    <Card variant="accent" style={[styles.card, {gap: spacing.md}]}>
      <View style={{gap: spacing.xs}}>
        <View style={[styles.header, {gap: spacing.xs}]}>
          <Icon name="question" size={theme.iconSize.sm} tone="accent" />
          <AppText variant="label" tone="accent">
            {prompt.header ??
              (prompt.type === 'choice' ? '需要你的选择' : '需要你的判断')}
          </AppText>
          {waiting ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : null}
        </View>
        <AppText variant="body">{prompt.question}</AppText>
      </View>

      {prompt.type === 'choice' ? (
        <ChoiceOptions
          options={prompt.options}
          multiSelect={prompt.multiSelect}
          selected={selected}
          disabled={!canAnswer}
          onChange={choose}
        />
      ) : prompt.type === 'score' ? (
        <ScoreScale
          min={prompt.min}
          max={prompt.max}
          lowLabel={prompt.lowLabel}
          highLabel={prompt.highLabel}
          value={typeof value === 'number' ? value : undefined}
          disabled={!canAnswer}
          onChange={setValue}
        />
      ) : (
        <BooleanOptions
          yesLabel={prompt.yesLabel}
          noLabel={prompt.noLabel}
          value={typeof value === 'boolean' ? value : undefined}
          disabled={!canAnswer}
          onChange={setValue}
        />
      )}

      {allowsCustom ? (
        <TextField
          value={custom}
          onChangeText={setCustom}
          placeholder="其他回答"
          accessibilityLabel="其他回答"
          editable={canAnswer}
          maxLength={ASK_USER_LIMITS.maxCustomAnswerLength}
          onSubmitEditing={confirm}
          onFocus={() => useAskUserStore.getState().pause(call.id)}
          onBlur={() => useAskUserStore.getState().resume(call.id)}
          submitOnReturn
        />
      ) : null}

      <Button label="确定" onPress={confirm} disabled={!canSubmit} fullWidth />

      {waiting ? (
        <AppText variant="caption" tone="tertiary">
          {sent ? '已提交，正在继续生成…' : '等待问题就绪…'}
        </AppText>
      ) : pending ? (
        <AskUserCountdown
          key={`${pending.expiresAt}-${pending.paused ? 'paused' : 'running'}`}
          expiresAt={pending.expiresAt}
          timeoutMs={pending.timeoutMs}
          paused={pending.paused}
          remainingMs={pending.remainingMs}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginVertical: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  answerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  answerText: {
    flexShrink: 1,
  },
});
