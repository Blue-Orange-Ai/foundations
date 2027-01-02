import React from 'react';
import { Icon } from '@blue-orange-ai/foundations-icons';
import { EmojiWrapper, emojiHtmlToText } from '@blue-orange-ai/foundations-core';
import { IChatReaction } from '../../../../interfaces/ChatInterfaces';

import './MessageReactions.css';

interface Props {
    reactions: IChatReaction[];
    currentUserId: string;
    onToggleReaction?: (emoji: string) => void;
    onAddReaction?: (emoji: string) => void;
}

export const MessageReactions: React.FC<Props> = ({
    reactions,
    currentUserId,
    onToggleReaction,
    onAddReaction
}) => {

    if (reactions.length === 0) {
        return null;
    }

    const handleToggle = (emoji: string) => {
        if (onToggleReaction) {
            onToggleReaction(emoji);
        }
    };

    const handleAddReaction = (emoji: string) => {
        if (onAddReaction) {
            onAddReaction(emoji);
        }
    };

    return (
        <div className="blue-orange-chat-reactions-container">
            {reactions.map((reaction) => {
                const isActive = reaction.userIds.includes(currentUserId);
                const className = isActive
                    ? 'blue-orange-chat-reactions-pill blue-orange-chat-reactions-pill-active'
                    : 'blue-orange-chat-reactions-pill';

                return (
                    <button
                        key={reaction.emoji}
                        className={className}
                        onClick={() => handleToggle(reaction.emoji)}
                    >
                        {/* Any member chooses this string, so it is shown as text. */}
                        <span className="blue-orange-chat-reactions-emoji">
                            {emojiHtmlToText(reaction.emoji)}
                        </span>
                        <span className="blue-orange-chat-reactions-count">
                            {reaction.userIds.length}
                        </span>
                    </button>
                );
            })}
            <EmojiWrapper onSelection={handleAddReaction}>
                <button className="blue-orange-chat-reactions-add">
                    <Icon icon="add-line" />
                </button>
            </EmojiWrapper>
        </div>
    );
};
