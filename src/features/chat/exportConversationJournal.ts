import {exportFile} from '../../adapters/files/exportFile';
import {APP_VERSION, CONVERSATION_LOG} from '../../config/appConfig';
import {
  CONVERSATION_EVENT_VERSION,
  type ConversationEvent,
} from '../../domain/chat/conversationEvent';
import {readConversationFacts} from './chatRuntime';

function diagnosticEvent(event: ConversationEvent) {
  const {payload, ...envelope} = event;
  switch (payload.type) {
    case 'run.started': {
      const {operation, ...metadata} = payload;
      return {...envelope, payload: {...metadata, operation: operation.kind}};
    }
    case 'run.ended': {
      const {type, runId, outcome, durationMs} = payload;
      return {...envelope, payload: {type, runId, outcome, durationMs}};
    }
    case 'tool.ended': {
      const {type, runId, round, toolCallId, outcome, durationMs, failureKind} =
        payload;
      return {
        ...envelope,
        payload: {
          type,
          runId,
          round,
          toolCallId,
          outcome,
          durationMs,
          failureKind,
        },
      };
    }
    case 'model.started':
    case 'model.ended':
    case 'tool.started':
      return {...envelope, payload};
    default:
      return undefined;
  }
}

export async function buildConversationDiagnostics(
  conversationId: string,
): Promise<string> {
  const {events, issues} = await readConversationFacts(conversationId);
  const diagnostics = events
    .map(diagnosticEvent)
    .filter(event => event !== undefined);
  if (!diagnostics.length && !issues.length) return '';
  const header = {
    type: 'journal.export.conversation',
    schemaVersion: CONVERSATION_EVENT_VERSION,
    conversationId,
    exportedAt: Date.now(),
    appVersion: APP_VERSION,
    events: diagnostics.length,
  };
  return (
    [
      header,
      ...diagnostics,
      ...issues.map(({position, reason, segment, line}) => ({
        type: 'journal.issue',
        position,
        reason,
        segment,
        line,
      })),
    ]
      .map(line => JSON.stringify(line))
      .join('\n') + '\n'
  );
}

export async function exportConversationJournal(
  conversationId: string,
): Promise<boolean> {
  const content = await buildConversationDiagnostics(conversationId);
  if (!content) return false;
  const suffix =
    conversationId.replace(/[^a-z0-9]/gi, '').slice(-8) || 'conversation';
  await exportFile({
    name: CONVERSATION_LOG.exportName.replace('.jsonl', `-${suffix}.jsonl`),
    content,
    mime: 'text/plain',
    encoding: 'utf8',
  });
  return true;
}
