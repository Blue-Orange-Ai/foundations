// ---------------------------------------------------------------------------
// Splits a markdown message into plain-markdown runs and ```mermaid fences.
//
// Core's `MarkdownText` renders a whole markdown string to sanitized HTML, so a
// mermaid fence would come out as a highlighted code block. Rather than patch
// that HTML after the fact, the message is cut into segments up front: the
// markdown runs still go through `MarkdownText` unchanged, and each mermaid
// fence becomes its own React element, so a diagram already drawn keeps its
// identity while the rest of the reply streams in.
//
// The cut is made by remark (the same parser `MarkdownText` uses), so fences
// are found exactly where markdown says they are — not inside other code
// blocks, and with ``` / ~~~, longer fences and indentation all handled. Only
// fences at the top level of the document are lifted out; one nested in a list
// or a quote stays part of the markdown and renders as code.
// ---------------------------------------------------------------------------

import { unified } from 'unified';
import remarkParse from 'remark-parse';

export type MarkdownSegment =
    | { kind: 'markdown'; text: string }
    | {
          kind: 'mermaid';
          /** The diagram source between the fences. */
          code: string;
          /**
           * Whether the closing fence has arrived. While a reply streams, an
           * open fence runs to the end of the text and its source is not yet
           * a whole diagram, so it should not be drawn.
           */
          complete: boolean;
      };

const MERMAID_LANG = /^mermaid$/i;
const OPENING_FENCE = /^ {0,3}(`{3,}|~{3,})/;

const parser = unified().use(remarkParse);

/**
 * Whether a fenced code block's source (from its opening fence to wherever
 * remark ended it) closes with a fence of the same kind, at least as long.
 */
const isClosed = (source: string): boolean => {
    const lines = source.replace(/\s+$/, '').split('\n');
    if (lines.length < 2) return false;
    const open = OPENING_FENCE.exec(lines[0]);
    if (!open) return false;
    const fenceChar = open[1][0] === '`' ? '`' : '~';
    const close = new RegExp(`^ {0,3}\\${fenceChar}{${open[1].length},}\\s*$`);
    return close.test(lines[lines.length - 1]);
};

/**
 * Split markdown into ordered segments. Text with no top-level mermaid fence
 * comes back as a single markdown segment, so callers render it exactly as
 * they would have without diagram support.
 */
export const splitMermaid = (text: string): MarkdownSegment[] => {
    if (!text || !/mermaid/i.test(text)) return [{ kind: 'markdown', text }];

    const tree: any = parser.parse(text);
    const segments: MarkdownSegment[] = [];
    let cursor = 0;

    for (const node of tree.children || []) {
        if (node.type !== 'code' || !node.lang || !MERMAID_LANG.test(node.lang)) continue;
        const start = node.position?.start?.offset;
        const end = node.position?.end?.offset;
        if (typeof start !== 'number' || typeof end !== 'number') continue;

        const before = text.slice(cursor, start);
        if (before.trim()) segments.push({ kind: 'markdown', text: before });
        segments.push({
            kind: 'mermaid',
            code: node.value || '',
            complete: isClosed(text.slice(start, end)),
        });
        cursor = end;
    }

    if (segments.length === 0) return [{ kind: 'markdown', text }];

    const rest = text.slice(cursor);
    if (rest.trim()) segments.push({ kind: 'markdown', text: rest });
    return segments;
};
