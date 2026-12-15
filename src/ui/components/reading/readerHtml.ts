import type {DocumentSnapshot, ReadingPosition} from '../../../domain/reading';
import type {ThemeColors} from '../../theme/tokens';
import html from '../../../../reader-web/compiled';
import type {ReaderData} from './readerProtocol';

export function readerHtml(
  {blocks, revision}: DocumentSnapshot,
  colors: ThemeColors,
  position: ReadingPosition,
  collaborative: boolean,
) {
  const data: ReaderData = {blocks, revision, colors, position, collaborative};
  return html.replace('__READER_DATA__', () =>
    JSON.stringify(data).replace(/</g, '\\u003c'),
  );
}
