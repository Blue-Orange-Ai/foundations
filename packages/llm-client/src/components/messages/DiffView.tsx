import React, { useMemo, useState } from 'react';
import { Icon } from '@blue-orange-ai/foundations-icons';

import { FileDiff } from '../../interfaces/AgentProtocol';
import { diffLines, diffStats, toHunks } from '../../services/LineDiff';
import './DiffView.css';

interface Props {
    diff: FileDiff;
    /** Unchanged lines shown around each change (default 3). */
    context?: number;
    /** Lines shown before "Show all" (default 400). */
    maxLines?: number;
}

/**
 * A unified diff of one file: path, +added/−removed counts, and the changed
 * hunks with line numbers. A new file (no `old_text`) shows as all additions.
 */
export const DiffView: React.FC<Props> = ({ diff, context = 3, maxLines = 400 }) => {
    const [showAll, setShowAll] = useState(false);
    const lines = useMemo(
        () => diffLines(diff.old_text, diff.new_text, diff.start_line ?? 1),
        [diff.old_text, diff.new_text, diff.start_line],
    );
    const hunks = useMemo(() => toHunks(lines, context), [lines, context]);
    const stats = useMemo(() => diffStats(lines), [lines]);
    const isNew = diff.old_text == null;

    let budget = showAll ? Infinity : maxLines;
    let truncated = false;

    return (
        <div className="blue-orange-llm-diff">
            <div className="blue-orange-llm-diff-header">
                <Icon icon={isNew ? 'file-add-line' : 'file-edit-line'} />
                <span className="blue-orange-llm-diff-path">{diff.path}</span>
                {isNew && <span className="blue-orange-llm-diff-badge">new</span>}
                <span className="blue-orange-llm-diff-added">+{stats.added}</span>
                <span className="blue-orange-llm-diff-removed">−{stats.removed}</span>
            </div>
            {hunks.length === 0 ? (
                <div className="blue-orange-llm-diff-empty">No changes</div>
            ) : (
                <div className="blue-orange-llm-diff-body">
                    {hunks.map((hunk, h) => {
                        if (budget <= 0) {
                            truncated = true;
                            return null;
                        }
                        const shown = hunk.lines.slice(0, budget);
                        if (shown.length < hunk.lines.length) truncated = true;
                        budget -= shown.length;
                        return (
                            <React.Fragment key={h}>
                                {hunk.skippedBefore > 0 && (
                                    <div className="blue-orange-llm-diff-skip">⋯ {hunk.skippedBefore} unchanged lines</div>
                                )}
                                {shown.map((line, i) => (
                                    <div key={i} className={`blue-orange-llm-diff-line blue-orange-llm-diff-${line.type}`}>
                                        <span className="blue-orange-llm-diff-no">{line.oldNo ?? ''}</span>
                                        <span className="blue-orange-llm-diff-no">{line.newNo ?? ''}</span>
                                        <span className="blue-orange-llm-diff-sign">
                                            {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
                                        </span>
                                        <span className="blue-orange-llm-diff-text">{line.text || ' '}</span>
                                    </div>
                                ))}
                            </React.Fragment>
                        );
                    })}
                    {truncated && (
                        <button type="button" className="blue-orange-llm-diff-more" onClick={() => setShowAll(true)}>
                            Show the whole diff
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};
