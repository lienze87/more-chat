import type {Mark} from '../../../domain/annotations';
import type {
  ReadingBlock,
  ReadingPosition,
  TextRange,
} from '../../../domain/reading';
import type {ReadingMode} from '../../../domain/settings/types';
import type {ThemeColors} from '../../theme/tokens';

export interface ReaderData {
  revision: string;
  blocks: ReadingBlock[];
  colors: ThemeColors;
  position: ReadingPosition;
  collaborative: boolean;
}
export type ReaderMark = Pick<
  Mark,
  'id' | 'color' | 'kind' | 'range' | 'text' | 'author'
>;
export interface ReaderCommand {
  image?: string;
  uri?: string;
  covered?: number;
  scrollMode?: 'half' | 'compact' | 'default' | null;
  discussions?: {block: number; count: number}[];
  showImages?: boolean;
  marks?: ReaderMark[];
  noteMode?: ReadingMode;
  jump?: number;
  start?: number;
  clear?: boolean;
}
export interface ReaderEvent {
  ready?: boolean;
  image?: string;
  url?: string;
  file?: string;
  compact?: boolean;
  position?: ReadingPosition;
  selection?: TextRange | null;
  selectionBox?: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>;
  original?: string;
  ask?: string;
  marks?: string[];
  discussion?: number;
}
