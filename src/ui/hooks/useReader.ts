import {readLocalImage} from '../../features/extensions/appFiles';
import {analysisParts} from '../../features/reading/parseDocument';
import {useAnalysis} from '../../features/reading/taskRuntime';
import {openExternalUrl} from '../../adapters/platform/linking';
import {toLocalFilePath} from '../../features/extensions/filePaths';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {BackHandler, Keyboard, useWindowDimensions} from 'react-native';
import {arxivProvider} from '../../adapters/api/arxiv';
import {READING} from '../../config/appConfig';
import type {Conversation} from '../../domain/chat/types';
import {
  rangeSchema,
  sameRange,
  type DocumentSnapshot,
  type ReadingContext,
  type ReadingPosition,
  type TextRange,
} from '../../domain/reading';
import {
  discussionIndex,
  excerpt,
  readingContext,
} from '../../features/reading/context';
import {
  beginning,
  loadDocument,
  loadPosition,
  paper,
  rememberDocument,
  savePosition,
} from '../../features/reading/library';
import {openActionMenu, openPrompt, showAlert} from '../primitives/dialogStore';
import {useTheme} from '../theme/ThemeProvider';
import {
  loadMarks,
  noMarks,
  useMarks,
  loadNoteMode,
  saveNoteMode,
  type NoteMode,
} from '../../features/reading/annotations';
import type {MarkColor, MarkKind} from '../../domain/annotations';
import {readerHtml} from '../components/reading/readerHtml';
import {
  emptyContent,
  loadContent,
  useContent,
} from '../../features/reading/content';
import {analysisMenu, manageAnalysis} from '../components/reading/analysisMenu';

type Panel = 'closed' | 'half' | 'full';
type Session = {
  doc: DocumentSnapshot;
  initial: ReadingPosition;
  target?: number;
  conversationId: string;
};

export function promptPaper(
  onSubmit: (value: string) => void,
  initialValue = '',
) {
  openPrompt({
    title: '导入 arXiv 论文',
    prompt: {
      placeholder: '论文链接或编号',
      initialValue: initialValue.trim(),
      submitText: '打开',
      validate: value =>
        arxivProvider.resolve(value)
          ? undefined
          : '请输入有效的 arXiv 链接或论文编号。',
      onSubmit,
    },
  });
}

function formatted(entries: [string, (typeof emptyContent.items)[string]][]) {
  return entries.map(([id, item]) => [
    id,
    {...item, parts: analysisParts(item.text)},
  ]);
}

export function useReader(
  conversationId: string | undefined,
  conversations: Conversation[],
  showDiscussion: (id: string, index: number) => void,
  openFile: (path: string) => void,
) {
  const {colors} = useTheme();
  const [session, setSession] = useState<Session>();
  const [showImages, setShowImages] = useState(true);
  const [showDiscussions, setShowDiscussions] = useState(true);
  const [compact, setCompact] = useState(false);
  const [panel, setPanel] = useState<Panel>('closed');
  const [markColor, setMarkColor] = useState<MarkColor>('yellow');
  type Draft = {
    revision: string;
    range: TextRange;
    analysis?: ReadingContext['analysis'];
  };
  const [draft, setDraft] = useState<Draft>();
  function setSelection(
    range?: TextRange,
    analysis?: ReadingContext['analysis'],
  ) {
    setDraft(
      range && doc ? {revision: doc.revision, range, analysis} : undefined,
    );
  }
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [back, setBack] = useState<ReadingPosition[]>([]);
  const wide = useWindowDimensions().width >= READING.wideWidth;
  const position = useRef(beginning);
  const send = useRef<(message: string) => void>(() => {});
  const generation = useRef(0);
  const doc =
    session?.conversationId === conversationId ? session?.doc : undefined;
  const selected = doc && draft?.revision === doc.revision ? draft : undefined;
  const selection = selected?.range;
  const [sheet, setSheet] = useState<{
    ids?: string[];
    kind?: MarkKind;
    range?: TextRange;
    groupId?: string;
  } | null>(null);
  const marks = useMarks(state =>
    doc ? (state[doc.revision] ?? noMarks) : noMarks,
  );
  const [noteMode, setNoteMode] = useState<NoteMode>('expanded');
  const highlights = useMemo(
    () =>
      marks.map(({id, range, color, kind, text, author}) => ({
        id,
        range,
        color,
        kind,
        text,
        author,
      })),
    [marks],
  );
  useEffect(() => {
    if (doc)
      void loadMarks(doc.revision).catch(() =>
        showAlert('无法加载标注', '请重新打开文档。'),
      );
  }, [doc]);
  useEffect(() => {
    if (doc && ready)
      send.current(
        JSON.stringify({revision: doc.revision, marks: highlights, noteMode}),
      );
  }, [doc, ready, highlights, noteMode]);
  const html = useMemo(
    () => (session ? readerHtml(session.doc, colors, session.initial) : ''),
    [session, colors],
  );
  const post = useCallback(
    (data: object) =>
      send.current(JSON.stringify({...data, revision: doc?.revision})),
    [doc?.revision],
  );

  const content = useContent(state =>
    doc ? (state[doc.revision] ?? emptyContent) : emptyContent,
  );
  const sent = useRef(emptyContent.items);
  useEffect(() => {
    if (doc)
      void loadContent(doc.revision).catch(() =>
        showAlert('无法加载解析', '请重新打开文档。'),
      );
  }, [doc]);
  useEffect(() => {
    if (!ready || !doc) return;
    const previous = sent.current;
    const changes = Object.entries(content.items).filter(
      ([id, item]) => previous[id] !== item,
    );
    const removed = Object.keys(previous).filter(id => !content.items[id]);
    const task = useAnalysis.getState().progress;
    const reveal =
      task?.revision === doc.revision &&
      task.plan.scope !== 'document' &&
      (task.plan.scope !== 'section' || task.plan.kind === 'summary')
        ? changes.find(([, item]) => item.taskId === task.id)?.[0]
        : undefined;
    post({
      analysis: {changes: formatted(changes), removed, modes: content.modes},
      reveal,
    });
    sent.current = content.items;
  }, [doc, ready, content.items, content.modes, post]);

  const close = useCallback(() => {
    generation.current++;
    Keyboard.dismiss();
    setSheet(null);
    setSession(undefined);
    setDraft(undefined);
    setBack([]);
    setLoading(false);
    setPanel('closed');
  }, []);
  useEffect(
    () => () => {
      generation.current++;
    },
    [conversationId],
  );
  useEffect(() => {
    if (!doc) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (panel !== 'closed') setPanel('closed');
        else close();
        return true;
      },
    );
    return () => subscription.remove();
  }, [doc, panel, close]);

  const discussions = useMemo(
    () => discussionIndex(conversations, doc, selection),
    [conversations, doc, selection],
  );
  const discussionIds = JSON.stringify([...discussions.keys()]);
  useEffect(() => {
    send.current(
      JSON.stringify({
        revision: doc?.revision,
        discussions: showDiscussions ? JSON.parse(discussionIds) : [],
        showImages,
      }),
    );
  }, [doc, discussionIds, showDiscussions, showImages]);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!doc) return;
    return () => {
      clearTimeout(timer.current);
      void savePosition(doc.revision, position.current).catch(() => {});
    };
  }, [doc]);

  function receive(data: string) {
    if (!doc) return;
    const event = JSON.parse(data);
    if (event.revision !== doc.revision) return;
    if (typeof event.image === 'string') {
      const image = event.image;
      if (
        doc.blocks.some(block =>
          [...(block.images ?? []), ...(block.trailingImages ?? [])].some(
            item => item.src === image,
          ),
        )
      )
        void readLocalImage(image)
          .then(uri => post({image, uri}))
          .catch(() => post({image}));
    } else if (
      typeof event.url === 'string' &&
      /^https?:\/\//i.test(event.url)
    ) {
      openExternalUrl(event.url);
    } else if (typeof event.file === 'string') {
      const target = toLocalFilePath(event.file);
      if (target) openFile(target);
    } else if (typeof event.compact === 'boolean') {
      if (wide || selection || sheet || panel === 'full') return;
      if (event.compact && panel === 'half') setPanel('closed');
      setCompact(event.compact);
    } else if (event.ready) {
      setReady(true);
      sent.current = content.items;
      post({
        discussions: showDiscussions ? [...discussions.keys()] : [],
        showImages,
        marks: highlights,
        noteMode,
        analysis: {
          changes: formatted(Object.entries(content.items)),
          removed: [],
          modes: content.modes,
        },
        jump: session?.target,
      });
    } else if (
      event.position &&
      doc.blocks[event.position.first] &&
      doc.blocks[event.position.last]
    ) {
      position.current = event.position;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void savePosition(doc.revision, event.position).catch(() => {});
      }, READING.progressDelayMs);
    } else if (event.selection) {
      const result = rangeSchema.safeParse(event.selection);
      if (
        result.success &&
        doc.blocks[result.data.last] &&
        excerpt(doc, result.data).trim()
      )
        setDraft(current =>
          current?.revision === doc.revision &&
          sameRange(current.range, result.data)
            ? current
            : {revision: doc.revision, range: result.data},
        );
    } else if (event.analysisId) {
      const item = content.items[event.analysisId];
      if (!item) return;
      if (event.action === 'ask') {
        setSelection(item.range, {kind: item.kind, text: item.text});
        setPanel('half');
      } else if (event.action === 'original') jumpMark(item.range);
      else if (event.action === 'manage') manageAnalysis(doc, item);
    } else if (event.original || event.ask) {
      const item = marks.find(
        mark => mark.id === (event.original ?? event.ask),
      );
      if (!item) return;
      if (event.ask) {
        setSelection(item.range);
        setPanel('half');
      } else {
        jumpMark(item.range);
      }
    } else if (Array.isArray(event.marks)) {
      setSheet({ids: event.marks});
    } else if (event.discussion !== undefined) {
      const indexes = discussions.get(event.discussion) ?? [];
      const reveal = ({id, index}: (typeof indexes)[number]) => {
        if (id !== conversationId) {
          setSession(current => current && {...current, conversationId: id});
          setSelection();
        }
        setPanel('half');
        showDiscussion(id, index);
      };
      if (indexes.length === 1 && indexes[0].id === conversationId)
        reveal(indexes[0]);
      else if (indexes.length)
        openActionMenu(
          '相关讨论',
          [...indexes]
            .sort((a, b) => b.time - a.time)
            .map(item => ({
              text: item.text,
              onPress: () => reveal(item),
            })),
        );
    }
  }

  async function open(
    load: () => Promise<DocumentSnapshot>,
    target?: number,
    expected?: ReadingContext,
    groupId?: string,
  ) {
    if (!conversationId) return;
    Keyboard.dismiss();
    const token = ++generation.current;
    setLoading(true);
    try {
      const document = await load();
      const [initial, mode] = await Promise.all([
        loadPosition(document.revision),
        loadNoteMode(document.revision),
      ]);
      if (token !== generation.current) return;
      if (target !== undefined && !document.blocks[target])
        throw new Error('引用位置已失效。');
      if (
        expected?.selection &&
        expected.quote &&
        !excerpt(document, expected.selection).startsWith(expected.quote)
      )
        throw new Error('选文与文档内容不一致。');
      if (document.revision === doc?.revision) {
        if (target !== undefined) {
          setBack(items => [...items, position.current]);
          post({jump: target});
        }
      } else {
        setBack([]);
        setSelection(undefined);
        setNoteMode(mode);
        setReady(false);
        setShowImages(true);
        setShowDiscussions(true);
        setCompact(false);
        setSession({doc: document, initial, target, conversationId});
      }
      setSheet(groupId ? {groupId} : null);
      setPanel(target === undefined ? 'closed' : 'half');
      if (arxivProvider.resolve(document.source))
        await rememberDocument(conversationId, document.revision);
    } catch (error) {
      if (token === generation.current)
        showAlert(
          '无法打开文档',
          [(error as Error).message, expected?.quote]
            .filter(Boolean)
            .join('\n'),
          [
            {text: '取消', style: 'cancel'},
            {text: '重试', onPress: () => void open(load, target, expected)},
          ],
        );
    } finally {
      if (token === generation.current) setLoading(false);
    }
  }

  function clear() {
    setSelection(undefined);
    post({clear: true});
  }

  function jumpMark(range: TextRange) {
    setSheet(null);
    setBack(items => [...items, position.current]);
    setPanel('closed');
    post({jump: range.first, start: range.start});
  }

  return {
    doc,
    noteMode,
    showImages,
    setShowImages,
    showDiscussions,
    setShowDiscussions,
    hasDiscussions: discussions.size > 0,
    analysis: () => {
      if (doc) analysisMenu(doc, selection?.first ?? position.current.first);
    },
    changeNoteMode: (mode: NoteMode) => {
      if (!doc) return;
      setNoteMode(mode);
      void saveNoteMode(doc.revision, mode).catch(() =>
        showAlert('无法保存批注显示设置', '此次设置仅在当前页面生效。'),
      );
    },
    html,
    receive,
    post,
    send,
    loading,
    close,
    panel,
    compact,
    setPanel,
    wide,
    selection,
    analysisSource: selected?.analysis,
    setSelection,
    clear,
    marks,
    markColor,
    setMarkColor,
    sheet,
    setSheet,
    openGroup: (revision: string, groupId: string) =>
      open(() => loadDocument(revision), undefined, undefined, groupId),
    jumpMark,
    mark: (kind: MarkKind) => {
      if (!doc) return;
      const i = position.current.first;
      const range = selection ?? {
        first: i,
        last: i,
        start: 0,
        end: doc.blocks[i].text.length,
      };
      setSheet({kind, range});
    },
    openPaper: (url: string) => open(() => paper(url)),
    snapshot: () => {
      if (!doc) return;
      const context = readingContext(doc, position.current, selection);
      if (selected?.analysis) context.analysis = selected.analysis;
      return context;
    },
    openRevision: (revision: string, target?: number) =>
      open(() => loadDocument(revision), target),
    reference: (reading: ReadingContext, target: number) =>
      open(() => loadDocument(reading.revision), target, reading),
    ready,
    contents: () => {
      setPanel('closed');
      post({toc: true});
    },
    previous: back.length
      ? () => {
          post({restore: back.at(-1)});
          setBack(items => items.slice(0, -1));
        }
      : undefined,
  };
}
