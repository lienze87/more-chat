import {useIsFocused} from '@react-navigation/native';
import {previewKind} from '../../features/files/fileKinds';
import {openMarkdown} from './openMarkdown';
import {readLocalImage} from '../../features/extensions/appFiles';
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
import {openActionMenu, showAlert} from '../primitives/dialogStore';
import {useTheme} from '../theme/ThemeProvider';
import {loadMarks, noMarks, useMarks} from '../../features/reading/annotations';
import type {MarkColor, MarkKind} from '../../domain/annotations';
import {readerHtml} from '../components/reading/readerHtml';
import type {
  ReaderEvent,
  ReaderCommand,
} from '../components/reading/readerProtocol';
import {useSettingsStore} from '../../features/settings/settingsStore';

type Panel = 'closed' | 'half' | 'full';

type Sheet = {
  ids?: string[];
  kind?: MarkKind;
  range?: TextRange;
  groupId?: string;
};
type Side = {kind: 'contents'} | {kind: 'sheet'; sheet: Sheet};
type Session = {
  doc: DocumentSnapshot;
  initial: ReadingPosition;
  target?: number;
  conversationId?: string;
};

type ReaderOptions =
  | {
      mode: 'preview';
      session: Pick<Session, 'doc' | 'initial'>;
    }
  | {
      mode: 'collaboration';
      conversationId?: string;
      conversations: Conversation[];
      showDiscussion: (id: string, index: number) => void;
    };

export function useReader(
  options: ReaderOptions,
  previewFile: (path: string) => void,
) {
  const focused = useIsFocused();
  const preview = options.mode === 'preview';
  const conversationId = preview ? undefined : options.conversationId;
  const {colors} = useTheme();
  const settings = useSettingsStore(state => state.settings);
  const noteMode = settings.readerNoteMode;
  const showImages = settings.readerShowImages;
  const showDiscussions = settings.readerShowDiscussions;
  const [active, setSession] = useState<Session>();
  const session: Session | undefined = preview ? options.session : active;
  const [compact, setCompact] = useState(false);
  const [panel, setPanelState] = useState<Panel>('closed');
  const [markColor, setMarkColor] = useState<MarkColor>('yellow');
  type Draft = {
    revision: string;
    range: TextRange;
  };
  const [draft, setDraft] = useState<Draft>();
  const [selectionBox, setSelectionBox] =
    useState<ReaderEvent['selectionBox']>();
  const [side, setSide] = useState<Side>();
  const contentsOpen = side?.kind === 'contents';
  const sheet = side?.kind === 'sheet' ? side.sheet : undefined;
  function setSelection(range?: TextRange) {
    if (range) setSide(undefined);
    if (!range) setSelectionBox(undefined);
    setDraft(range && doc ? {revision: doc.revision, range} : undefined);
  }
  const setContentsOpen = useCallback((isOpen: boolean) => {
    if (!isOpen) {
      setSide(current => (current?.kind === 'contents' ? undefined : current));
      return;
    }
    Keyboard.dismiss();
    setPanelState('closed');
    setDraft(undefined);
    setSelectionBox(undefined);
    setSide({kind: 'contents'});
  }, []);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const setPanel = useCallback((next: Panel) => {
    if (next !== 'closed') setSide(undefined);
    setPanelState(next);
  }, []);
  const wide = useWindowDimensions().width >= READING.wideWidth;
  const position = useRef<ReadingPosition>(session?.initial ?? beginning);
  const send = useRef<(message: string) => void>(() => {});
  const generation = useRef(0);
  const doc =
    session?.conversationId === conversationId ? session?.doc : undefined;
  const selected = doc && draft?.revision === doc.revision ? draft : undefined;
  const selection = selected?.range;
  const setSheet = useCallback((value: Sheet | null) => {
    if (!value) {
      setSide(current => (current?.kind === 'sheet' ? undefined : current));
      return;
    }
    setDraft(undefined);
    setSelectionBox(undefined);
    setSide({kind: 'sheet', sheet: value});
  }, []);
  const marks = useMarks(state =>
    doc ? (state[doc.revision] ?? noMarks) : noMarks,
  );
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
    () =>
      session ? readerHtml(session.doc, colors, session.initial, !preview) : '',
    [session, colors, preview],
  );
  const post = useCallback(
    (data: ReaderCommand) =>
      send.current(JSON.stringify({...data, revision: doc?.revision})),
    [doc?.revision],
  );

  const close = useCallback(() => {
    generation.current++;
    Keyboard.dismiss();
    setSide(undefined);
    setSession(undefined);
    setDraft(undefined);
    setSelectionBox(undefined);
    setLoading(false);
    setPanel('closed');
  }, [setPanel]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [conversationId],
  );
  useEffect(() => {
    if (!doc || !focused || preview) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (side) setSide(undefined);
        else if (panel !== 'closed') setPanel('closed');
        else close();
        return true;
      },
    );
    return () => subscription.remove();
  }, [doc, panel, side, close, setPanel, focused, preview]);

  const conversations = preview ? undefined : options.conversations;
  const discussions = useMemo(
    () => discussionIndex(conversations ?? [], doc, selection),
    [conversations, doc, selection],
  );
  const discussionSummary = useMemo(
    () =>
      [...discussions].map(([block, items]) => ({
        block,
        count: items.length,
      })),
    [discussions],
  );
  useEffect(() => {
    send.current(
      JSON.stringify({
        revision: doc?.revision,
        discussions: showDiscussions ? discussionSummary : [],
        showImages,
      }),
    );
  }, [doc, discussionSummary, showDiscussions, showImages]);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!doc) return;
    position.current = session?.initial ?? beginning;
    return () => {
      clearTimeout(timer.current);
      void savePosition(doc.revision, position.current).catch(() => {});
    };
  }, [doc, session?.initial]);

  function openFile(path: string) {
    if (!preview && previewKind(path) === 'markdown') {
      void open(() => openMarkdown(path));
    } else previewFile(path);
  }

  function receive(data: string) {
    if (!doc) return;
    const event: ReaderEvent & {revision: string} = JSON.parse(data);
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
      post({
        discussions: showDiscussions ? discussionSummary : [],
        showImages,
        marks: highlights,
        noteMode,
        jump: session?.target,
      });
    } else if (
      event.position &&
      doc.blocks[event.position.first] &&
      doc.blocks[event.position.last]
    ) {
      const current = event.position;
      position.current = current;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void savePosition(doc.revision, current).catch(() => {});
      }, READING.progressDelayMs);
    } else if (event.selection === null) {
      setSelection(undefined);
    } else if (event.selection) {
      const result = rangeSchema.safeParse(event.selection);
      if (
        result.success &&
        doc.blocks[result.data.last] &&
        excerpt(doc, result.data).trim()
      ) {
        setDraft(current =>
          current?.revision === doc.revision &&
          sameRange(current.range, result.data)
            ? current
            : {revision: doc.revision, range: result.data},
        );
        if (event.selectionBox) setSelectionBox(event.selectionBox);
      }
    } else if (event.selectionBox) {
      setSelectionBox(event.selectionBox);
    } else if (event.original || event.ask) {
      const item = marks.find(
        mark => mark.id === (event.original ?? event.ask),
      );
      if (!item || (preview && event.ask)) return;
      if (event.ask) {
        setSelection(item.range);
        setPanel('half');
      } else {
        jumpMark(item.range);
      }
    } else if (Array.isArray(event.marks)) {
      setSheet({ids: event.marks});
    } else if (!preview && event.discussion !== undefined) {
      const indexes = discussions.get(event.discussion) ?? [];
      const reveal = ({id, index}: (typeof indexes)[number]) => {
        if (id !== conversationId) {
          setSession(current => current && {...current, conversationId: id});
          setSelection();
        }
        setPanel('half');
        options.showDiscussion(id, index);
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
      const initial = await loadPosition(document.revision);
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
          post({jump: target});
        }
      } else {
        setSelection(undefined);
        setSide(undefined);
        setReady(false);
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
    setSelectionBox(undefined);
    post({clear: true});
  }

  function jumpTo(index: number, start?: number) {
    setSide(undefined);
    setSelection(undefined);
    post({jump: index, start});
  }

  function jumpMark(range: TextRange) {
    setPanel('closed');
    jumpTo(range.first, range.start);
  }

  return {
    preview,
    openFile,
    saveProgress: () => doc && savePosition(doc.revision, position.current),
    doc,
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
    selectionBox,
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
    snapshot: () =>
      doc ? readingContext(doc, position.current, selection) : undefined,
    openRevision: (revision: string, target?: number) =>
      open(() => loadDocument(revision), target),
    reference: (reading: ReadingContext, target: number) =>
      open(() => loadDocument(reading.revision), target, reading),
    ready,
    contentsOpen,
    setContentsOpen,
    openContents: () => setContentsOpen(true),
    jumpTo,
  };
}
