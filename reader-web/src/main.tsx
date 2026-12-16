import {batch} from 'solid-js';
import {render} from 'solid-js/web';
import {data, emit, listen} from './bridge/transport';
import {Document, updateDocument} from './components/Document';
import {resolveImage} from './components/Figure';
import {
  main,
  restore,
  jump,
  updateViewport,
  preservePosition,
} from './dom/viewport';
import './dom/selection';
import './styles/reader.css';

for (const [key, color] of Object.entries(data.colors)) {
  if (typeof color === 'string')
    document.documentElement.style.setProperty('--' + key, color);
}

render(() => <Document />, main);
listen(command => {
  if (command.image) resolveImage(command.image, command.uri);
  updateViewport(command);
  if (
    command.discussions ||
    command.marks ||
    command.showImages !== undefined
  ) {
    preservePosition(() =>
      batch(() => {
        if (command.showImages !== undefined)
          main.classList.toggle('hide-images', !command.showImages);
        updateDocument(command);
      }),
    );
  }
  if (command.jump !== undefined) jump(command.jump, command.start);
  if (command.clear) getSelection()?.removeAllRanges();
});
restore(data.position);
emit({ready: true});
