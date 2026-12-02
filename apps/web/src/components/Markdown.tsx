'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeHighlight from 'rehype-highlight';
import { memo } from 'react';
import { CodeBlock } from './CodeBlock';

/**
 * Sanitization schema: default GitHub-style schema plus the bits chat needs —
 * class names for syntax highlighting, GFM tables, task lists, safe images
 * (http/https/data-inline only, never javascript:).
 */
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    'img',
    'details',
    'summary',
  ],
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', /^language-./, /^hljs./, 'hljs'],
    ],
    span: [...(defaultSchema.attributes?.span ?? []), ['className', /^hljs-/]],
    h1: ['id', 'className'],
    h2: ['id', 'className'],
    h3: ['id', 'className'],
    h4: ['id', 'className'],
    input: ['type', 'checked', 'disabled'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    a: [...(defaultSchema.attributes?.a ?? []), 'target', 'rel'],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ['http', 'https'],
  },
};

interface MarkdownProps {
  content: string;
}

function MarkdownImpl({ content }: MarkdownProps): React.ReactElement {
  return (
    <div className="markdown-body break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          [rehypeSanitize, sanitizeSchema],
          [rehypeHighlight, { detect: false, ignoreMissing: true }],
        ]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {children}
            </a>
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

/** Memoized: streamed messages re-render per delta only when content changes. */
export const Markdown = memo(MarkdownImpl, (prev, next) => prev.content === next.content);
