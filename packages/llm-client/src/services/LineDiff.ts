// ---------------------------------------------------------------------------
// LineDiff — a small line-based diff for rendering agent file edits.
//
// Common prefix/suffix are trimmed first (most agent edits touch a few lines of
// a larger text), then the middle is diffed with an LCS table. Pathologically
// large middles fall back to "all removed, all added" rather than freezing the
// UI.
// ---------------------------------------------------------------------------

export type DiffLineType = 'equal' | 'add' | 'del';

export interface DiffLine {
    type: DiffLineType;
    text: string;
    /** 1-based line number in the old text (equal / del). */
    oldNo?: number;
    /** 1-based line number in the new text (equal / add). */
    newNo?: number;
}

export interface DiffHunk {
    lines: DiffLine[];
    /** Unchanged lines hidden before this hunk. */
    skippedBefore: number;
}

const MAX_TABLE = 2_000_000;

const splitLines = (text: string | null | undefined): string[] => {
    if (!text) return [];
    const lines = text.split('\n');
    // A trailing newline does not start another line.
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
};

export const diffLines = (
    oldText: string | null | undefined,
    newText: string | null | undefined,
    /** Line number of the first line, for a diff of part of a file. */
    startLine = 1,
): DiffLine[] => {
    const a = splitLines(oldText);
    const b = splitLines(newText);
    const out = diffFromStart(a, b);
    if (startLine === 1) return out;
    const shift = startLine - 1;
    return out.map((l) => ({
        ...l,
        ...(l.oldNo !== undefined ? { oldNo: l.oldNo + shift } : {}),
        ...(l.newNo !== undefined ? { newNo: l.newNo + shift } : {}),
    }));
};

const diffFromStart = (a: string[], b: string[]): DiffLine[] => {

    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }

    const out: DiffLine[] = [];
    for (let i = 0; i < start; i++) out.push({ type: 'equal', text: a[i], oldNo: i + 1, newNo: i + 1 });

    const midA = a.slice(start, endA);
    const midB = b.slice(start, endB);
    const n = midA.length;
    const m = midB.length;

    if (n * m > MAX_TABLE) {
        midA.forEach((text, i) => out.push({ type: 'del', text, oldNo: start + i + 1 }));
        midB.forEach((text, j) => out.push({ type: 'add', text, newNo: start + j + 1 }));
    } else {
        // lcs[i][j] = LCS length of midA[i..] and midB[j..], in one flat array.
        const w = m + 1;
        const lcs = new Uint32Array((n + 1) * w);
        for (let i = n - 1; i >= 0; i--) {
            for (let j = m - 1; j >= 0; j--) {
                lcs[i * w + j] =
                    midA[i] === midB[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
            }
        }
        let i = 0;
        let j = 0;
        while (i < n || j < m) {
            if (i < n && j < m && midA[i] === midB[j]) {
                out.push({ type: 'equal', text: midA[i], oldNo: start + i + 1, newNo: start + j + 1 });
                i++;
                j++;
            } else if (i < n && (j >= m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
                // Deletions first on a tie, as unified diffs show them.
                out.push({ type: 'del', text: midA[i], oldNo: start + i + 1 });
                i++;
            } else {
                out.push({ type: 'add', text: midB[j], newNo: start + j + 1 });
                j++;
            }
        }
    }

    for (let k = 0; k < a.length - endA; k++) {
        out.push({ type: 'equal', text: a[endA + k], oldNo: endA + k + 1, newNo: endB + k + 1 });
    }
    return out;
};

/** Group a diff into hunks with `context` unchanged lines around each change. */
export const toHunks = (lines: DiffLine[], context = 3): DiffHunk[] => {
    const changed = lines.map((l) => l.type !== 'equal');
    if (!changed.some(Boolean)) return [];
    const keep = lines.map((_, i) => {
        for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) {
            if (changed[k]) return true;
        }
        return false;
    });
    const hunks: DiffHunk[] = [];
    let skipped = 0;
    let current: DiffHunk | null = null;
    lines.forEach((line, i) => {
        if (!keep[i]) {
            skipped++;
            current = null;
            return;
        }
        if (!current) {
            current = { lines: [], skippedBefore: skipped };
            hunks.push(current);
            skipped = 0;
        }
        current.lines.push(line);
    });
    return hunks;
};

export const diffStats = (lines: DiffLine[]) => ({
    added: lines.filter((l) => l.type === 'add').length,
    removed: lines.filter((l) => l.type === 'del').length,
});
