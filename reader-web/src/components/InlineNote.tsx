import {createEffect, createSignal} from 'solid-js';
import type {ReadingMode} from '../../../src/domain/settings/types';
import type {ReaderMark} from '../../../src/ui/components/reading/readerProtocol';
import {data, emit} from '../bridge/transport';
import {visible} from '../dom/viewport';
export function InlineNote(props: {item: ReaderMark; mode: ReadingMode}) {
  const item = props.item;
  const [expanded, setExpanded] = createSignal(props.mode === 'expanded');
  createEffect(() => setExpanded(props.mode === 'expanded'));
  return (
    <aside
      class="inline-note"
      hidden={props.mode === 'hidden'}
      style={{'border-color': data.colors.marks[item.color]}}
    >
      <header>
        <button
          class="toggle"
          aria-expanded={expanded()}
          onClick={() => {
            setExpanded(value => !value);
            visible();
          }}
        >
          {item.author === 'user' ? '我的批注' : 'AI 批注'}
        </button>
        <button onClick={() => emit({original: item.id})}>查看原文</button>
        {data.collaborative && (
          <button onClick={() => emit({ask: item.id})}>追问</button>
        )}
        <button aria-label="管理批注" onClick={() => emit({marks: [item.id]})}>
          •••
        </button>
      </header>
      <div class="body" hidden={!expanded()}>
        {item.text}
      </div>
    </aside>
  );
}
