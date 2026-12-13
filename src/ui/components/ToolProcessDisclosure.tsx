import React, {type ReactNode} from 'react';
import type {ClientToolCall} from '../../domain/chat/types';
import {CollapsibleCard} from './CollapsibleCard';
import {presentWebToolProcess} from './webToolPresentation';

/** 把一段连续的思考 / 查阅步骤收进同一个折叠容器。 */
export function ToolProcessDisclosure({
  calls,
  children,
}: {
  calls: ClientToolCall[];
  children: ReactNode;
}) {
  const web = calls.filter(call => call.name !== 'document');
  const documents = calls.length - web.length;
  const failed = calls.filter(
    call => call.name === 'document' && call.status === 'failed',
  ).length;
  const label = [
    web.length ? presentWebToolProcess(web) : null,
    documents
      ? (failed ? '查阅原文 ' : '已查阅原文 ') + documents + ' 次'
      : null,
    failed ? failed + ' 次失败' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <CollapsibleCard
      icon={web.length ? 'globe' : 'book'}
      label={label}
      testID={web.length ? 'web-process' : 'document-process'}
    >
      {children}
    </CollapsibleCard>
  );
}
