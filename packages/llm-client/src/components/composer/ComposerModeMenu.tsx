// ---------------------------------------------------------------------------
// ComposerModeMenu — the agent-mode chip in the composer's control row
// (e.g. "Plan" / "Default" for Claude Code, or an ACP agent's own modes).
// Same chip + ContextMenu treatment as the model picker.
// ---------------------------------------------------------------------------

import React from 'react';
import { Icon } from '@blue-orange-ai/foundations-icons';
import { ContextMenu, IContextMenuItem, IContextMenuType, SimpleTooltip } from '@blue-orange-ai/foundations-core';

import { AgentMode } from '../../interfaces/AgentProtocol';
import './Composer.css';

interface Props {
    modes: AgentMode[];
    value?: string;
    onChange: (modeId: string) => void;
    disabled?: boolean;
}

export const ComposerModeMenu: React.FC<Props> = ({ modes, value, onChange, disabled }) => {
    const selected = modes.find((m) => m.id === value) ?? modes[0];

    const items: IContextMenuItem[] = [
        { label: 'Mode', type: IContextMenuType.HEADING },
        ...modes.map((mode) => ({
            label: mode.name,
            type: IContextMenuType.CONTENT,
            rightIcon: mode.id === selected?.id ? 'ri-check-line' : undefined,
            value: mode,
        })),
    ];

    const handleClick = (row: IContextMenuItem) => {
        const mode = row.value as AgentMode | undefined;
        if (row.type === IContextMenuType.CONTENT && mode && mode.id !== selected?.id) onChange(mode.id);
    };

    return (
        <ContextMenu items={items} onClick={handleClick} contextFixedToClick={false} disabled={disabled} maxHeight={320}>
            <SimpleTooltip key={selected?.id || 'none'} label={selected?.description || 'Change mode'}>
                <button
                    type="button"
                    className="blue-orange-llm-composer-chip blue-orange-llm-composer-mode"
                    disabled={disabled}
                    aria-label={`Mode: ${selected?.name ?? 'none'}`}
                >
                    <Icon icon="compass-3-line" />
                    <span className="blue-orange-llm-composer-chip-label">{selected?.name}</span>
                    <Icon icon="arrow-down-s-line" className="blue-orange-llm-composer-chip-caret" />
                </button>
            </SimpleTooltip>
        </ContextMenu>
    );
};
