import React from 'react';
import {CodeBlock} from './CodeBlock';

export function TextPreview({content}: {content: string}) {
  return <CodeBlock content={content} />;
}
