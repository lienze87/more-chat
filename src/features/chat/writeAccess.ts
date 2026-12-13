import {conversationLog} from '../../adapters/data/conversationLog/repository';

let writeAccess: Promise<boolean> | undefined;
export function hasWriteAccess() {
  return (writeAccess ??= conversationLog.claimWriter());
}
