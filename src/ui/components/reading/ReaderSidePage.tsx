import React from 'react';
import {PageHeader, Screen} from '../../primitives/Screen';
import {SidePage} from '../../primitives/SidePage';

/** 阅读器侧页骨架：从右侧滑入，顶部返回键与标题固定。 */
export function ReaderSidePage({
  title,
  onClose,
  onRequestClose,
  trailing,
  children,
}: {
  title: string;
  onClose: () => void;
  onRequestClose?: () => void;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SidePage onClose={onClose} onRequestClose={onRequestClose}>
      <Screen edges={['top', 'bottom']} background="surface">
        <PageHeader title={title} onBack={onClose} trailing={trailing} />
        {children}
      </Screen>
    </SidePage>
  );
}
