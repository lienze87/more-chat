import React, {useMemo} from 'react';
import {mathMarkup} from '../../features/reading/math';

export function Formula({source}: {source: string}) {
  const markup = useMemo(() => mathMarkup(source), [source]);
  if (!markup) return <span>{source}</span>;
  return (
    <span
      aria-label={source}
      style={{
        display: markup.includes('display="block"') ? 'block' : 'inline-block',
        verticalAlign: 'middle',
        maxWidth: '100%',
        overflowX: 'auto',
      }}
      dangerouslySetInnerHTML={{__html: markup}}
    />
  );
}
