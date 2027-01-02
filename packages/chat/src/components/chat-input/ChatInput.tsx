import React, {useCallback, useRef, useState} from "react";
import {Icon} from "@blue-orange-ai/foundations-icons";
import {RichText, RichTextDocument} from "@blue-orange-ai/foundations-core";
import {IChatMessage, IChatUser} from "../../interfaces/ChatInterfaces";
import {SnoozedBar} from "../chat-window/snoozed-bar/SnoozedBar";
import {v4 as uuidv4} from "uuid";
import {isMessageContentEmpty, messagePreview, serializeMessageContent} from "../../utils/messageContent";

import './ChatInput.css';

interface Props {
    /** `content` is the message as a serialized TipTap JSON document (see RenderRichText). */
    onSend: (content: string, mentions: string[], attachments: any[]) => void;
    placeholder?: string;
    replyTo?: IChatMessage | null;
    onCancelReply?: () => void;
    users?: Array<{ id: string; name: string }>;
    typingUsers?: IChatUser[];
    snoozedUsers?: IChatUser[];
    focus?: boolean;
}

export const ChatInput: React.FC<Props> = ({
    onSend,
    placeholder = "Type a message...",
    replyTo,
    onCancelReply,
    users,
    typingUsers = [],
    snoozedUsers = [],
    focus = false
}) => {
    const [content, setContent] = useState<RichTextDocument | string>("");
    const [mentions, setMentions] = useState<string[]>([]);
    const [attachments, setAttachments] = useState<any[]>([]);
    const [clearState, setClearState] = useState("");

    const handleChange = useCallback((
        _html: string,
        newMentions: string[],
        newAttachments: any[],
        filesUploading: boolean,
        document: RichTextDocument
    ) => {
        setContent(document);
        setMentions(newMentions);
        setAttachments(newAttachments);
    }, []);

    const handleSend = useCallback(() => {
        if (isMessageContentEmpty(content) && attachments.length === 0) {
            return;
        }
        onSend(serializeMessageContent(content), mentions, attachments);
        setContent("");
        setMentions([]);
        setAttachments([]);
        setClearState(uuidv4());
    }, [content, mentions, attachments, onSend]);

    const getTypingText = (): string | null => {
        if (!typingUsers || typingUsers.length === 0) return null;
        const count = typingUsers.length;
        if (count === 1) return `${typingUsers[0].user.name} is typing...`;
        if (count === 2) return `${typingUsers[0].user.name} and ${typingUsers[1].user.name} are typing...`;
        const othersCount = count - 2;
        return `${typingUsers[0].user.name}, ${typingUsers[1].user.name}, and ${othersCount} ${othersCount === 1 ? 'other is' : 'others are'} typing...`;
    };

    const typingText = getTypingText();

    return (
        <div className="blue-orange-chat-input-wrapper">
            {snoozedUsers.length > 0 && (
                <SnoozedBar snoozedUsers={snoozedUsers} />
            )}
            <div className="blue-orange-chat-input-container">
                {replyTo && (
                    <div className="blue-orange-chat-input-reply-banner">
                        <div className="blue-orange-chat-input-reply-content">
                            <span className="blue-orange-chat-input-reply-label">
                                Replying to <strong>{replyTo.sender.user.name}</strong>
                            </span>
                            <span className="blue-orange-chat-input-reply-snippet">
                                {messagePreview(replyTo.content, 80)}
                            </span>
                        </div>
                        <button
                            className="blue-orange-chat-input-reply-close"
                            onClick={onCancelReply}
                            aria-label="Cancel reply"
                        >
                            <Icon icon="close-line"></Icon>
                        </button>
                    </div>
                )}
                <div className="blue-orange-chat-input-editor-row">
                    <div className="blue-orange-chat-input-editor">
                        <RichText
                            placeholder={placeholder}
                            allowEmojis={true}
                            allowMentions={true}
                            displayFormatting={true}
                            singleLine={true}
                            focus={focus}
                            clearState={clearState}
                            onChange={handleChange}
                            onEnter={handleSend}
                        />
                    </div>
                    <button
                        className={`blue-orange-chat-input-send-btn ${
                            !isMessageContentEmpty(content) || attachments.length > 0
                                ? "blue-orange-chat-input-send-btn-active"
                                : ""
                        }`}
                        onClick={handleSend}
                        aria-label="Send message"
                    >
                        <Icon icon="send-plane-2-fill"></Icon>
                    </button>
                </div>
            </div>
            <div className="blue-orange-chat-input-typing">
                {typingText || '\u00A0'}
            </div>
        </div>
    );
};
