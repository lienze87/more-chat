import {For, createSignal} from 'solid-js';
import {createStore, reconcile} from 'solid-js/store';
import type {ReadingMode} from '../../../src/domain/settings/types';
import type {
  ReaderMark,
  ReaderCommand,
} from '../../../src/ui/components/reading/readerProtocol';
import {data} from '../bridge/transport';
import {nodes, drawMarks} from '../dom/text';
import {Figure} from './Figure';
import {InlineNote} from './InlineNote';
import {Discussion} from './Discussion';
const [notes, setNotes] = createStore<Record<number, ReaderMark[]>>({});
const [counts, setCounts] = createStore<Record<number, number>>({});
const [mode, setMode] = createSignal<ReadingMode>('expanded');

export function updateDocument(command: ReaderCommand) {
  if (command.discussions)
    setCounts(
      reconcile(
        Object.fromEntries(
          command.discussions.map(({block, count}) => [block, count]),
        ),
      ),
    );
  if (command.marks) {
    drawMarks(command.marks);
    const grouped: Record<number, ReaderMark[]> = {};
    for (const item of command.marks) {
      if (item.text) (grouped[item.range.last] ??= []).push(item);
    }
    setNotes(reconcile(grouped));
    if (command.noteMode) setMode(command.noteMode);
  }
}
function Block(props: {index: number}) {
  const i = props.index;
  const block = data.blocks[i];
  return (
    <>
      <For each={block.images}>{image => <Figure image={image} />}</For>
      {nodes[i]}
      <For each={block.trailingImages}>{image => <Figure image={image} />}</For>
      <For each={notes[i]}>
        {item => <InlineNote item={item} mode={mode()} />}
      </For>

      <Discussion index={i} count={counts[i]} />
    </>
  );
}
export function Document() {
  return <For each={nodes}>{(_, index) => <Block index={index()} />}</For>;
}
