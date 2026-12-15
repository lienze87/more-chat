import {Show} from 'solid-js';
import {emit} from '../bridge/transport';

export function Discussion(props: {index: number; count?: number}) {
  return (
    <Show when={props.count}>
      <button
        class="talk"
        data-block={props.index}
        aria-label={'查看讨论 ' + props.count}
        onClick={() => emit({discussion: props.index})}
      >
        <span>{(props.count ?? 0) > 99 ? '99+' : props.count}</span>
      </button>
    </Show>
  );
}
