import React, {useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  Platform,
  ScrollView,
  View,
} from 'react-native';
import {READING} from '../../../config/appConfig';
import {
  colors,
  kinds,
  type Mark,
  type MarkColor,
} from '../../../domain/annotations';
import {
  saveMark,
  useMarkConfirmation,
} from '../../../features/reading/annotations';
import {excerpt} from '../../../features/reading/context';
import type {useReader} from '../../hooks/useReader';
import {AppText} from '../../primitives/AppText';
import {Button} from '../../primitives/Button';
import {Divider} from '../../primitives/Divider';
import {PageHeader, Screen, ContentColumn} from '../../primitives/Screen';
import {SegmentedControl} from '../../primitives/SegmentedControl';
import {SearchField} from '../../primitives/SearchField';
import {IconButton} from '../../primitives/IconButton';
import {Icon} from '../../primitives/Icon';
import {webPointer} from '../../primitives/interaction';
import {TextField} from '../../primitives/TextField';
import {useTheme} from '../../theme/ThemeProvider';

const labels = {
  yellow: '黄色',
  green: '绿色',
  blue: '蓝色',
  red: '红色',
  purple: '紫色',
};
const kindLabels = {highlight: '高亮', note: '批注', bookmark: '书签'};
type Reader = ReturnType<typeof useReader>;

export function Palette({
  value,
  onChange,
  clear,
}: {
  value?: MarkColor;
  onChange: (value: MarkColor) => void;
  clear?: () => void;
}) {
  const {colors: theme, controlSize, radius, iconSize} = useTheme();
  return (
    <View
      style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}
    >
      {colors.options.map(color => (
        <Pressable
          key={color}
          accessibilityRole="button"
          accessibilityLabel={labels[color]}
          accessibilityState={{selected: value === color}}
          testID={'color-' + color}
          style={({pressed}) => [
            webPointer,
            {
              width: controlSize.touch,
              height: controlSize.touch,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.7 : 1,
            },
          ]}
          onPress={() => onChange(color)}
        >
          <View
            style={{
              width: controlSize.compactCircle,
              height: controlSize.compactCircle,
              borderRadius: radius.pill,
              backgroundColor: theme.marks[color],
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {value === color ? (
              <Icon name="checkmark" size={iconSize.lg} tone="primary" />
            ) : null}
          </View>
        </Pressable>
      ))}
      {clear ? (
        <Button label="全部颜色" variant="plain" size="sm" onPress={clear} />
      ) : null}
    </View>
  );
}

export function AnnotationPanel({reader}: {reader: Reader}) {
  const {doc, sheet, marks} = reader;
  const {spacing, radius, controlSize, colors: theme} = useTheme();
  const [edit, setEdit] = useState<Mark>();
  const [color, setColor] = useState(reader.markColor);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [author, setAuthor] = useState('all');
  const [kind, setKind] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [filter, setFilter] = useState<MarkColor>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  if (!sheet || !doc) return null;
  const range = edit?.range ?? sheet.range;
  const mode = edit?.kind ?? sheet.kind;
  const close = () => reader.setSheet(null);
  const filterCount = [author !== 'all', kind !== 'all', !!filter].filter(
    Boolean,
  ).length;
  const items = marks.filter(
    item =>
      (!sheet.ids || sheet.ids.includes(item.id)) &&
      (!sheet.groupId || item.groupId === sheet.groupId) &&
      (kind === 'all' || item.kind === kind) &&
      (author === 'all' || item.author === author) &&
      (!filter || filter === item.color) &&
      (item.quote + ' ' + item.text)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  async function submit(action: Parameters<typeof saveMark>[1]) {
    if (busy || !doc) return;
    setBusy(true);
    try {
      const result = await saveMark(doc, action);
      if (action.op === 'create' || action.op === 'update')
        reader.setMarkColor(color);
      reader.clear();
      if (action.op === 'undo')
        setError(
          '撤销了 ' +
            result.removed +
            ' 条，保留了 ' +
            result.kept +
            ' 条已编辑标注。',
        );
      else close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal visible onRequestClose={close} animationType="slide">
      <Screen edges={['top', 'bottom']} background="surface">
        <PageHeader
          title={mode ? (edit ? '编辑' : '添加') + kindLabels[mode] : '标注'}
          onBack={close}
        />
        <KeyboardAvoidingView
          style={{flex: 1}}
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
        >
          <ScrollView keyboardShouldPersistTaps="handled">
            <ContentColumn style={{padding: spacing.lg, gap: spacing.md}}>
              {error ? <AppText tone="warning">{error}</AppText> : null}
              {range && mode ? (
                <>
                  <AppText variant="footnote" tone="secondary">
                    {doc.blocks[range.first].section}
                  </AppText>
                  <AppText
                    numberOfLines={6}
                    style={{
                      backgroundColor: theme.marks[color],
                      borderRadius: radius.md,
                      overflow: 'hidden',
                      padding: spacing.md,
                    }}
                  >
                    {excerpt(doc, range)}
                  </AppText>
                  <Palette value={color} onChange={setColor} />
                  <TextField
                    label={mode === 'note' ? '批注' : '备注（可选）'}
                    value={text}
                    onChangeText={setText}
                    maxLength={READING.maxNoteChars}
                    multiline
                    autoFocus={mode === 'note'}
                    testID="annotation-text"
                  />
                  <Button
                    label="保存"
                    fullWidth
                    testID="annotation-save"
                    disabled={busy || (mode === 'note' && !text.trim())}
                    onPress={() =>
                      void submit(
                        edit
                          ? {
                              op: 'update',
                              id: edit.id,
                              version: edit.version,
                              color,
                              text: text.trim(),
                            }
                          : {
                              op: 'create',
                              kind: mode,
                              range,
                              color,
                              text: text.trim(),
                            },
                      )
                    }
                  />
                </>
              ) : (
                <>
                  {!sheet.ids ? (
                    <>
                      <SearchField
                        placeholder="搜索原文和批注"
                        testID="annotation-search"
                        value={query}
                        onChangeText={setQuery}
                      />
                      <View
                        style={{
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        {!sheet.groupId ? (
                          <Button
                            label={
                              reader.selection
                                ? '为选文添加书签'
                                : '为当前位置添加书签'
                            }
                            icon="bookmark"
                            size="sm"
                            variant="plain"
                            testID="bookmark-position"
                            onPress={() => reader.mark('bookmark')}
                          />
                        ) : null}
                        <Button
                          label={
                            (showFilters ? '收起筛选' : '筛选') +
                            (filterCount ? ' (' + filterCount + ')' : '')
                          }
                          icon="filter"
                          size="sm"
                          variant={filterCount ? 'soft' : 'plain'}
                          testID="annotation-filters"
                          onPress={() => setShowFilters(value => !value)}
                        />
                      </View>
                      {showFilters ? (
                        <>
                          {!sheet.ids && !sheet.groupId ? (
                            <>
                              <AppText variant="label">行内批注</AppText>
                              <SegmentedControl
                                options={[
                                  {value: 'expanded', label: '展开'},
                                  {value: 'collapsed', label: '折叠'},
                                  {value: 'hidden', label: '隐藏'},
                                ]}
                                value={reader.noteMode}
                                onChange={reader.changeNoteMode}
                              />
                            </>
                          ) : null}

                          <SegmentedControl
                            options={[
                              {value: 'all', label: '全部'},
                              {value: 'user', label: '我的'},
                              {value: 'assistant', label: 'AI'},
                            ]}
                            value={author}
                            onChange={setAuthor}
                          />
                          <SegmentedControl
                            options={[
                              {value: 'all', label: '所有类型'},
                              ...kinds.options.map(value => ({
                                value,
                                label: kindLabels[value],
                              })),
                            ]}
                            value={kind}
                            onChange={setKind}
                          />
                          <Palette
                            value={filter}
                            onChange={next =>
                              setFilter(next === filter ? undefined : next)
                            }
                            clear={() => setFilter(undefined)}
                          />
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {!items.length ? (
                    <AppText tone="secondary" align="center">
                      {marks.length
                        ? '没有匹配的标注'
                        : '选中原文后即可添加高亮、批注或书签。'}
                    </AppText>
                  ) : null}
                  {items.map(item => (
                    <View key={item.id} style={{gap: spacing.sm}}>
                      <Divider />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityHint="定位到对应原文"
                        testID="annotation-jump"
                        onPress={() => reader.jumpMark(item.range)}
                        style={[
                          webPointer,
                          {gap: spacing.sm, minHeight: controlSize.touch},
                        ]}
                      >
                        <AppText tone="secondary" variant="footnote">
                          {item.author === 'user' ? '我的' : 'AI'} ·{' '}
                          {kindLabels[item.kind]} ·{' '}
                          {doc.blocks[item.range.first]?.section}
                        </AppText>
                        <AppText
                          numberOfLines={3}
                          style={{
                            padding: spacing.md,
                            borderRadius: radius.md,
                            overflow: 'hidden',
                            borderLeftWidth: spacing.xs,
                            borderLeftColor: theme.marks[item.color],
                            backgroundColor: theme.surfaceMuted,
                          }}
                        >
                          {item.quote}
                        </AppText>
                        {item.text ? <AppText>{item.text}</AppText> : null}
                      </Pressable>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <Button
                          label="追问"
                          size="sm"
                          variant="plain"
                          onPress={() => {
                            reader.setSelection(item.range);
                            reader.setPanel('half');
                            close();
                          }}
                        />
                        <IconButton
                          name="more"
                          accessibilityLabel={
                            more === item.id ? '收起标注操作' : '更多标注操作'
                          }
                          testID="annotation-more"
                          onPress={() => {
                            setRemoving(undefined);
                            setMore(more === item.id ? undefined : item.id);
                          }}
                        />
                      </View>
                      {more === item.id ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            backgroundColor: theme.surfaceMuted,
                            borderRadius: radius.md,
                          }}
                        >
                          <Button
                            label="编辑"
                            size="sm"
                            variant="plain"
                            onPress={() => {
                              setEdit(item);
                              setColor(item.color);
                              setText(item.text);
                            }}
                          />
                          <Button
                            label={removing === item.id ? '确认删除' : '删除'}
                            size="sm"
                            variant="dangerSoft"
                            disabled={busy}
                            onPress={() =>
                              removing === item.id
                                ? void submit({
                                    op: 'remove',
                                    id: item.id,
                                    version: item.version,
                                  })
                                : setRemoving(item.id)
                            }
                          />
                          {item.groupId && !sheet.groupId ? (
                            <Button
                              label="查看同组标注"
                              size="sm"
                              variant="plain"
                              onPress={() =>
                                reader.setSheet({groupId: item.groupId})
                              }
                            />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ))}
                  {sheet.groupId && items.length ? (
                    <Button
                      label="撤销本组 AI 标注"
                      variant="secondary"
                      disabled={busy}
                      onPress={() =>
                        void submit({op: 'undo', groupId: sheet.groupId!})
                      }
                    />
                  ) : null}
                </>
              )}
            </ContentColumn>
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    </Modal>
  );
}

export function MarkConfirmation() {
  const request = useMarkConfirmation(state => state.request);
  const {spacing} = useTheme();
  if (!request) return null;
  const {item, action, answer} = request;
  return (
    <Modal visible onRequestClose={() => answer(false)}>
      <Screen edges={['top', 'bottom']}>
        <PageHeader
          title={
            action.op === 'remove' ? '允许 AI 删除标注？' : '允许 AI 修改标注？'
          }
          onBack={() => answer(false)}
        />
        <ScrollView
          contentContainerStyle={{padding: spacing.lg, gap: spacing.lg}}
        >
          <AppText>{item.quote}</AppText>
          <AppText tone="secondary">{item.text}</AppText>
          {action.op === 'update' ? (
            <AppText>
              {labels[action.color ?? item.color]} · {action.text ?? item.text}
            </AppText>
          ) : null}
          <Button label="允许本次操作" onPress={() => answer(true)} />
          <Button
            label="取消"
            variant="secondary"
            onPress={() => answer(false)}
          />
        </ScrollView>
      </Screen>
    </Modal>
  );
}
