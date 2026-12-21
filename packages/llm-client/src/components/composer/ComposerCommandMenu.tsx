// ---------------------------------------------------------------------------
// ComposerCommandMenu — the slash-command list shown above the message box
// while the message is "/" followed by a partial command name.
// ---------------------------------------------------------------------------

import React, { useEffect, useRef } from 'react';

import { AgentCommand } from '../../interfaces/AgentProtocol';
import './Composer.css';

interface Props {
    commands: AgentCommand[];
    activeIndex: number;
    onHover: (index: number) => void;
    onSelect: (command: AgentCommand) => void;
}

/** Commands matching what follows the "/", best matches first. */
export const matchCommands = (commands: AgentCommand[], query: string, limit = 50): AgentCommand[] => {
    const q = query.toLowerCase();
    const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q));
    const contains = q
        ? commands.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q))
        : [];
    return [...starts, ...contains].slice(0, limit);
};

/** The partial command being typed, or null when the menu should be closed. */
export const slashQuery = (text: string): string | null => {
    const match = /^\/(\S*)$/.exec(text);
    return match ? match[1] : null;
};

export const ComposerCommandMenu: React.FC<Props> = ({ commands, activeIndex, onHover, onSelect }) => {
    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = listRef.current?.children[activeIndex] as HTMLElement | undefined;
        el?.scrollIntoView?.({ block: 'nearest' });
    }, [activeIndex]);

    return (
        <div className="blue-orange-llm-composer-commands" role="listbox" aria-label="Commands" ref={listRef}>
            {commands.map((command, i) => (
                <div
                    key={command.name}
                    role="option"
                    aria-selected={i === activeIndex}
                    className={`blue-orange-llm-composer-command${i === activeIndex ? ' blue-orange-llm-composer-command-active' : ''}`}
                    onMouseEnter={() => onHover(i)}
                    // mousedown, so the textarea keeps focus
                    onMouseDown={(e) => {
                        e.preventDefault();
                        onSelect(command);
                    }}
                >
                    <span className="blue-orange-llm-composer-command-name">
                        /{command.name}
                        {command.hint && <span className="blue-orange-llm-composer-command-hint"> {command.hint}</span>}
                    </span>
                    {command.description && (
                        <span className="blue-orange-llm-composer-command-description">{command.description}</span>
                    )}
                </div>
            ))}
        </div>
    );
};
