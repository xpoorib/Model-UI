import { describe, expect, it } from 'vitest';
import { SseParser } from './sse';

describe('SseParser', () => {
  it('parses complete events', () => {
    const p = new SseParser();
    const events = p.push('data: {"a":1}\n\ndata: [DONE]\n\n');
    expect(events).toEqual([
      ['{"a":1}'],
      ['[DONE]'],
    ]);
  });

  it('buffers partial chunks across boundaries', () => {
    const p = new SseParser();
    expect(p.push('data: {"x')).toEqual([]);
    expect(p.push('":1}\n')).toEqual([]);
    const events = p.push('\ndata: [DONE]\n\n');
    expect(events).toEqual([
      ['{"x":1}'],
      ['[DONE]'],
    ]);
  });

  it('joins multi-line data fields', () => {
    const p = new SseParser();
    const events = p.push('data: line1\ndata: line2\n\n');
    expect(events).toEqual([['line1', 'line2']]);
  });

  it('handles CRLF line endings', () => {
    const p = new SseParser();
    const events = p.push('data: hello\r\n\r\n');
    expect(events).toEqual([['hello']]);
  });

  it('ignores non-data fields and comments', () => {
    const p = new SseParser();
    const events = p.push(': keep-alive\nevent: message\ndata: val\n\n');
    expect(events).toEqual([['val']]);
  });
});
