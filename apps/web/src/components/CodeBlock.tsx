'use client';

import { useState, type ReactElement } from 'react';
import { Check, Copy, Download } from 'lucide-react';

interface CodeBlockProps {
  children: ReactElement<{ className?: string; children?: ReactElement<{ children?: string[] }> }>;
}

interface ExtractedCode {
  language: string;
  code: string;
}

function extract(children: ReactElement | undefined): ExtractedCode | null {
  if (!children?.props) return null;
  const className: string = children.props.className ?? '';
  const match = /language-([\w+-]+)/.exec(className);
  const codeElement = children.props.children;
  const code: string = typeof codeElement === 'string' ? codeElement : String(codeElement ?? '');
  return { language: match?.[1] ?? 'text', code: code.replace(/\n$/, '') };
}

/** Code block with language label, copy button, and download option. */
export function CodeBlock({ children }: CodeBlockProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const extracted = extract(children);

  const copy = async (): Promise<void> => {
    if (!extracted) return;
    try {
      await navigator.clipboard.writeText(extracted.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable (permissions) — ignore.
    }
  };

  const download = (): void => {
    if (!extracted) return;
    const ext = extracted.language === 'text' ? 'txt' : extracted.language;
    const blob = new Blob([extracted.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-border-subtle bg-surface-2">
      <div className="flex items-center justify-between border-b border-border-subtle bg-surface-3 px-3 py-1.5">
        <span className="font-mono text-xs text-text-muted">{extracted?.language ?? 'text'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={download}
            className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text-main"
            aria-label="Download code"
            title="Download"
          >
            <Download size={14} />
          </button>
          <button
            type="button"
            onClick={copy}
            className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text-main"
            aria-label={copied ? 'Copied' : 'Copy code'}
            title="Copy"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3 text-sm">
        <code className={children?.props?.className}>{children}</code>
      </pre>
    </div>
  );
}
