import { diffLines, diffStats, toHunks } from './LineDiff';

describe('LineDiff', () => {
    it('marks changed lines with old and new line numbers', () => {
        const lines = diffLines('a\nb\nc\n', 'a\nB\nc\nd\n');
        expect(lines).toEqual([
            { type: 'equal', text: 'a', oldNo: 1, newNo: 1 },
            { type: 'del', text: 'b', oldNo: 2 },
            { type: 'add', text: 'B', newNo: 2 },
            { type: 'equal', text: 'c', oldNo: 3, newNo: 3 },
            { type: 'add', text: 'd', newNo: 4 },
        ]);
        expect(diffStats(lines)).toEqual({ added: 2, removed: 1 });
    });

    it('treats a missing old text as a new file', () => {
        const lines = diffLines(null, 'x\ny');
        expect(lines.every((l) => l.type === 'add')).toBe(true);
        expect(diffStats(lines)).toEqual({ added: 2, removed: 0 });
    });

    it('keeps a few lines of context around each change and counts what it hides', () => {
        const old = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
        const next = old.replace('line 15', 'line fifteen');
        const hunks = toHunks(diffLines(old, next), 3);
        expect(hunks).toHaveLength(1);
        expect(hunks[0].skippedBefore).toBe(11);
        expect(hunks[0].lines.map((l) => l.text)).toEqual([
            'line 12', 'line 13', 'line 14', 'line 15', 'line fifteen', 'line 16', 'line 17', 'line 18',
        ]);
    });

    it('splits far-apart changes into separate hunks', () => {
        const old = Array.from({ length: 40 }, (_, i) => `l${i}`).join('\n');
        const next = old.replace('l2\n', 'L2\n').replace('l35', 'L35');
        expect(toHunks(diffLines(old, next), 3)).toHaveLength(2);
    });

    it('returns no hunks for identical text', () => {
        expect(toHunks(diffLines('same\n', 'same\n'))).toEqual([]);
    });
});

describe('LineDiff for part of a file', () => {
    it('numbers lines from where the snippet starts', () => {
        expect(diffLines('beta', 'BETA', 2)).toEqual([
            { type: 'del', text: 'beta', oldNo: 2 },
            { type: 'add', text: 'BETA', newNo: 2 },
        ]);
    });
});
