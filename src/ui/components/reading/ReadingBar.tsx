import React, {useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {sameRange} from '../../../domain/reading';
import {READING} from '../../../config/appConfig';
import type {MarkAction} from '../../../domain/annotations';
import {saveMark} from '../../../features/reading/annotations';
import {excerpt} from '../../../features/reading/context';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {IconButton} from '../../primitives/IconButton';
import {showAlert} from '../../primitives/dialogStore';
import {webPointer} from '../../primitives/interaction';
import {useTheme} from '../../theme/ThemeProvider';
import {confirmAnalysis} from './analysisMenu';
import {Palette} from './AnnotationPanel';

type QuickMark = {id: string; version: number; kind: 'highlight' | 'bookmark'};

export function ReadingBar({
  reader,
  ask,
  compact,
}: {
  reader: ReturnType<typeof useReader>;
  ask?: (question: string) => void;
  compact: boolean;
}) {
  const {colors, spacing, radius} = useTheme();
  const {doc, selection, markColor} = reader;
  const [recent, setRecent] = useState<QuickMark>();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const selected = useRef(selection);
  useEffect(() => {
    selected.current = selection;
    return () => {
      selected.current = undefined;
    };
  }, [selection]);
  const item =
    recent &&
    reader.marks.find(m => m.id === recent.id && m.version === recent.version);
  useEffect(() => {
    if (!recent || choosing || busy) return;
    const timer = setTimeout(() => setRecent(undefined), READING.quickUndoMs);
    return () => clearTimeout(timer);
  }, [recent, choosing, busy]);

  async function apply(action: MarkAction) {
    if (!doc || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await saveMark(doc, action);
      if (
        action.op === 'create' &&
        action.kind !== 'note' &&
        result.id &&
        result.version
      ) {
        setRecent({id: result.id, version: result.version, kind: action.kind});
        if (selection && sameRange(selected.current, selection)) reader.clear();
      } else if (
        action.op === 'update' &&
        result.version &&
        recent &&
        action.color
      ) {
        setRecent({...recent, version: result.version});
        reader.setMarkColor(action.color);
      } else setRecent(undefined);
      setChoosing(false);
    } catch (error) {
      showAlert('标注操作失败', (error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!doc) return null;
  const row = {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  } as const;
  const surface = reader.wide
    ? undefined
    : {
        backgroundColor: colors.surface,
        borderRadius: radius.xl,
        boxShadow: `0 2px ${spacing.md}px ${colors.shadow}`,
        marginTop: spacing.xs,
      };
  if (!selection) {
    if (!item || !recent) return null;
    return (
      <View style={surface}>
        <View style={row}>
          <AppText
            variant="label"
            accessibilityLiveRegion="polite"
            style={{flex: 1, marginLeft: spacing.sm}}
          >
            {recent.kind === 'highlight' ? '已高亮' : '已添加书签'}
          </AppText>
          <Button
            label="换色"
            variant="plain"
            size="sm"
            disabled={busy}
            testID="quick-color"
            onPress={() => setChoosing(!choosing)}
          />
          <Button
            label="撤销"
            variant="plain"
            size="sm"
            disabled={busy}
            testID="quick-undo"
            onPress={() =>
              void apply({op: 'remove', id: recent.id, version: recent.version})
            }
          />
          <IconButton
            name="close"
            accessibilityLabel="关闭标注提示"
            onPress={() => {
              setRecent(undefined);
              setChoosing(false);
            }}
          />
        </View>
        {choosing ? (
          <View style={{alignItems: 'center'}}>
            <Palette
              value={item.color}
              onChange={color =>
                void apply({
                  op: 'update',
                  id: item.id,
                  version: item.version,
                  color,
                })
              }
            />
          </View>
        ) : null}
      </View>
    );
  }
  function create(kind: QuickMark['kind']) {
    if (selection)
      void apply({
        op: 'create',
        kind,
        color: markColor,
        text: '',
        range: selection,
      });
  }
  if (compact) return null;
  return (
    <View style={surface}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        style={{flexGrow: 0}}
        contentContainerStyle={row}
      >
        <Button
          label="高亮"
          testID="reader-highlight"
          size="sm"
          variant="plain"
          disabled={busy}
          onPress={() => create('highlight')}
        />
        <Button
          label="批注"
          testID="reader-note"
          size="sm"
          variant="plain"
          disabled={busy}
          onPress={() => reader.mark('note')}
        />
        <Button
          label="书签"
          testID="reader-bookmark"
          size="sm"
          variant="plain"
          disabled={busy}
          onPress={() => create('bookmark')}
        />
        <View
          style={{
            height: spacing.xl,
            width: StyleSheet.hairlineWidth,
            backgroundColor: colors.borderStrong,
            marginHorizontal: spacing.sm,
          }}
        />
        <Button
          label="行内解析"
          testID="reader-analysis"
          size="sm"
          variant="plain"
          onPress={() =>
            confirmAnalysis(doc, {
              kind: 'explanation',
              scope: 'selection',
              index: selection.first,
              selection,
            })
          }
        />
        {!ask ? (
          <AppText variant="footnote" tone="secondary">
            请求处理中
          </AppText>
        ) : null}
        {['解释', '翻译'].map(label => (
          <Button
            key={label}
            disabled={!ask}
            label={label}
            accessibilityLabel={
              ask
                ? '发送请求：' + label + '选文'
                : label + '暂不可用，正在处理请求'
            }
            icon="spark"
            variant="plain"
            size="sm"
            testID={'reader-' + label}
            onPress={() => ask?.(label + '这段选文。')}
          />
        ))}
      </ScrollView>
    </View>
  );
}

export function ReadingExcerpt({
  reader,
  focusInput,
  compact,
}: {
  reader: ReturnType<typeof useReader>;
  focusInput: () => void;
  compact: boolean;
}) {
  const {colors, spacing, radius, controlSize} = useTheme();
  const {doc, selection, markColor} = reader;
  if (!doc || !selection) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.sm,
        marginHorizontal: spacing.lg,
        backgroundColor: colors.surfaceMuted,
        borderRadius: radius.md,
        borderLeftWidth: spacing.xs,
        borderLeftColor: colors.marks[markColor],
      }}
    >
      <Pressable
        testID="reader-提问"
        accessibilityRole="button"
        accessibilityLabel="针对选文提问"
        onPress={() => {
          if (reader.panel === 'closed') reader.setPanel('half');
          focusInput();
        }}
        style={[
          webPointer,
          {flex: 1, minHeight: controlSize.touch, justifyContent: 'center'},
        ]}
      >
        {!compact ? (
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            {doc.blocks[selection.first].section || doc.title}
          </AppText>
        ) : null}
        <AppText variant="label" numberOfLines={1}>
          {reader.analysisSource
            ? reader.analysisSource.kind === 'summary'
              ? '章节总结 · '
              : 'AI 解析 · '
            : ''}
          {excerpt(doc, selection)}
        </AppText>
      </Pressable>
      <IconButton
        name="close"
        accessibilityLabel="移除选文"
        onPress={reader.clear}
      />
    </View>
  );
}
