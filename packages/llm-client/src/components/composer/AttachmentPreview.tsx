import React from 'react';
import { Icon, IconFromClass } from '@blue-orange-ai/foundations-icons';

import { Attachment } from '../../interfaces/ChatInterfaces';
import './Composer.css';

interface Props {
    attachment: Attachment;
    /** A URL of the picture, shown instead of the file icon. */
    thumbnail?: string;
    onRemove: () => void;
}

const iconFor = (contentType?: string): string => {
    if (!contentType) return 'ri-file-3-line';
    if (contentType.startsWith('image/')) return 'ri-image-line';
    if (contentType === 'application/pdf') return 'ri-file-pdf-2-line';
    if (contentType.startsWith('audio/')) return 'ri-music-2-line';
    if (contentType.startsWith('video/')) return 'ri-film-line';
    return 'ri-file-3-line';
};

export const AttachmentPreview: React.FC<Props> = ({ attachment, thumbnail, onRemove }) => {
    const uploading =
        attachment.progress !== undefined && attachment.progress < 100 && !attachment.error;

    return (
        <div
            className={`blue-orange-llm-attach-preview${
                attachment.error ? ' blue-orange-llm-attach-preview-error' : ''
            }`}
            title={attachment.error ? `${attachment.filename}: ${attachment.error}` : attachment.filename}
        >
            {thumbnail ? (
                <img className="blue-orange-llm-attach-thumb" src={thumbnail} alt="" />
            ) : (
                <IconFromClass icon={iconFor(attachment.contentType)} className="blue-orange-llm-attach-icon" />
            )}
            <span className="blue-orange-llm-attach-name">{attachment.filename}</span>

            {uploading && (
                <span className="blue-orange-llm-attach-progress">{Math.round(attachment.progress || 0)}%</span>
            )}
            {attachment.error && <Icon icon="error-warning-line" className="blue-orange-llm-attach-err-icon" role="img" aria-label={attachment.error} />}

            <button type="button" className="blue-orange-llm-attach-remove" onClick={onRemove} aria-label="Remove">
                <Icon icon="close-line" />
            </button>

            {uploading && (
                <div className="blue-orange-llm-attach-bar">
                    <div
                        className="blue-orange-llm-attach-bar-fill"
                        style={{ width: `${attachment.progress || 0}%` }}
                    />
                </div>
            )}
        </div>
    );
};
