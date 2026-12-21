import { splitMermaid } from './MermaidSegments';

describe('splitMermaid', () => {
    it('leaves text without a mermaid fence whole', () => {
        const text = '# Title\n\n```ts\nconst a = 1;\n```\n';
        expect(splitMermaid(text)).toEqual([{ kind: 'markdown', text }]);
    });

    it('lifts a mermaid fence out from the markdown around it', () => {
        const text = 'Before\n\n```mermaid\ngraph TD\n  A --> B\n```\n\nAfter';
        expect(splitMermaid(text)).toEqual([
            { kind: 'markdown', text: 'Before\n\n' },
            { kind: 'mermaid', code: 'graph TD\n  A --> B', complete: true },
            { kind: 'markdown', text: '\n\nAfter' },
        ]);
    });

    it('handles tildes, longer fences and an upper-case language', () => {
        const segments = splitMermaid('~~~~Mermaid\npie\n  "a": 1\n~~~~\n');
        expect(segments).toEqual([{ kind: 'mermaid', code: 'pie\n  "a": 1', complete: true }]);
    });

    it('marks a fence that is still streaming as incomplete', () => {
        expect(splitMermaid('Here:\n\n```mermaid\ngraph TD\n  A --')).toEqual([
            { kind: 'markdown', text: 'Here:\n\n' },
            { kind: 'mermaid', code: 'graph TD\n  A --', complete: false },
        ]);
    });

    it('does not take a shorter fence as the close', () => {
        const [segment] = splitMermaid('````mermaid\ngraph TD\n```\n');
        expect(segment).toMatchObject({ kind: 'mermaid', complete: false });
    });

    it('ignores the word mermaid inside another code block', () => {
        const text = '````md\n```mermaid\ngraph TD\n```\n````\n';
        expect(splitMermaid(text)).toEqual([{ kind: 'markdown', text }]);
    });

    it('splits several diagrams in order', () => {
        const kinds = splitMermaid('```mermaid\na\n```\ntext\n```mermaid\nb\n```').map((s) => s.kind);
        expect(kinds).toEqual(['mermaid', 'markdown', 'mermaid']);
    });
});
