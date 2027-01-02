import React, { useMemo, useState } from 'react';
import { Icon, IconFromClass } from '@blue-orange-ai/foundations-icons';

import { DisplayActionType } from '../../interfaces/AgentProtocol';
import { ActionPart } from '../../interfaces/ChatInterfaces';
import { diffLines, diffStats } from '../../services/LineDiff';
import { DiffView } from './DiffView';
import './ActionBlock.css';

interface Props {
    part: ActionPart;
}

/** icon name per display-action type (matches the server's action taxonomy). */
const ACTION_ICON: Record<DisplayActionType, string> = {
    READ_FILE: 'ri-file-text-line',
    WRITE_FILE: 'ri-file-edit-line',
    GREP: 'ri-search-line',
    GLOB: 'ri-folders-line',
    WEB_SEARCH: 'ri-global-line',
    WEB_FETCH: 'ri-download-cloud-2-line',
    RUN_COMMAND: 'ri-terminal-box-line',
    DATABASE: 'ri-database-2-line',
    THINKING: 'ri-brain-line',
    CUSTOM: 'ri-tools-line',
};

const hasContent = (part: ActionPart): boolean =>
    Boolean((part.arguments && Object.keys(part.arguments).length) || part.detail || part.diffs?.length);

// The status comes from the agent's stream, and becomes part of a class name,
// so only the known values are used.
const statusClass = (status: unknown): string =>
    status === 'RUNNING' || status === 'ERROR' || status === 'COMPLETE' ? status.toLowerCase() : 'complete';

/**
 * Renders a tool call / display action inline in the assistant message — icon,
 * title and a RUNNING → COMPLETE/ERROR status, expandable to show the call
 * arguments and returned result (the assistant-ui tool-call treatment).
 */
export const ActionBlock: React.FC<Props> = ({ part }) => {
    const hasDiffs = Boolean(part.diffs && part.diffs.length);
    // Edits open on their diff straight away; other calls start collapsed.
    const [open, setOpen] = useState(hasDiffs);
    const expandable = hasContent(part);
    const stats = useMemo(() => {
        if (!part.diffs?.length) return null;
        return part.diffs
            .map((d) => diffStats(diffLines(d.old_text, d.new_text)))
            .reduce((acc, s) => ({ added: acc.added + s.added, removed: acc.removed + s.removed }), { added: 0, removed: 0 });
    }, [part.diffs]);
    const icon = ACTION_ICON[part.actionType] || ACTION_ICON.CUSTOM;

    const statusIcon =
        part.status === 'RUNNING'
            ? 'ri-loader-4-line blue-orange-llm-action-spin'
            : part.status === 'ERROR'
            ? 'ri-error-warning-line blue-orange-llm-action-error'
            : 'ri-check-line blue-orange-llm-action-done';

    return (
        <div className={`blue-orange-llm-action blue-orange-llm-action-${statusClass(part.status)}`}>
            <button
                type="button"
                className="blue-orange-llm-action-row"
                onClick={() => expandable && setOpen((o) => !o)}
                style={{ cursor: expandable ? 'pointer' : 'default' }}
            >
                <IconFromClass icon={icon} className="blue-orange-llm-action-icon" />
                <span className="blue-orange-llm-action-title">{part.title}</span>
                {stats && (
                    <span className="blue-orange-llm-action-diffstat">
                        <span className="blue-orange-llm-diff-added">+{stats.added}</span>{' '}
                        <span className="blue-orange-llm-diff-removed">−{stats.removed}</span>
                    </span>
                )}
                <IconFromClass icon={statusIcon} />
                {expandable && (
                    <Icon
                        icon="arrow-down-s-line"
                        className={`blue-orange-llm-action-chevron${
                            open ? ' blue-orange-llm-action-chevron-open' : ''
                        }`}
                    />
                )}
            </button>
            {open && expandable && (
                <div className="blue-orange-llm-action-detail">
                    {hasDiffs && (
                        <div className="blue-orange-llm-action-section">
                            {part.diffs!.map((diff, i) => (
                                <DiffView key={`${diff.path}-${i}`} diff={diff} />
                            ))}
                        </div>
                    )}
                    {!hasDiffs && part.arguments && Object.keys(part.arguments).length > 0 && (
                        <div className="blue-orange-llm-action-section">
                            <div className="blue-orange-llm-action-label">Arguments</div>
                            <pre className="blue-orange-llm-action-pre">
                                {JSON.stringify(part.arguments, null, 2)}
                            </pre>
                        </div>
                    )}
                    {part.detail && (
                        <div className="blue-orange-llm-action-section">
                            <div className="blue-orange-llm-action-label">
                                {part.status === 'ERROR' ? 'Error' : 'Result'}
                            </div>
                            <pre className="blue-orange-llm-action-pre">{part.detail}</pre>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
