import React, {type ReactNode} from 'react';
import type {ClientToolCall} from '../../domain/chat/types';
import {CollapsibleCard} from './CollapsibleCard';
import {presentWebToolProcess} from './webToolPresentation';

/** 把一段连续的思考 / 网页工具步骤收进同一个折叠容器。 */
export function ToolProcessDisclosure({
  calls,
  children,
}: {
  calls: ClientToolCall[];
  children: ReactNode;
}) {
  return (
    <CollapsibleCard
      icon="globe"
      label={presentWebToolProcess(calls)}
      testID="web-process"
    >
      {children}
    </CollapsibleCard>
  );
}
