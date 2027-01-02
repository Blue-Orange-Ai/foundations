import React, { useEffect, useState } from 'react';
import { Icon, IconFromClass } from '@blue-orange-ai/foundations-icons';
import { Image, Pdf, sanitizeMediaUrl, sanitizeUrl } from '@blue-orange-ai/foundations-core';

import { useAttachmentStore, useMediaClient } from '../providers/LlmAgentProvider';
import { Attachment } from '../../interfaces/ChatInterfaces';
import './MediaView.css';

export interface MediaViewData {
    /** An attachment's, for the app's attachment store. */
    uuid?: string | null;
    filename?: string | null;
    contentType?: string | null;
    mediaType?: string | null;
    url?: string | null;
    mediaId?: number | null;
    size?: number | null;
}

interface Props {
    media: MediaViewData;
    /** Rendered pixel height for images (drives fragment selection). */
    height?: number;
    compact?: boolean;
}

const isImage = (m: MediaViewData): boolean =>
    (m.mediaType || '').toUpperCase() === 'IMAGE' || (m.contentType || '').startsWith('image/');

const isPdf = (m: MediaViewData): boolean =>
    (m.mediaType || '').toUpperCase() === 'PDF' || m.contentType === 'application/pdf';

const isType = (m: MediaViewData, type: 'video' | 'audio'): boolean =>
    (m.mediaType || '').toUpperCase() === type.toUpperCase() || (m.contentType || '').startsWith(`${type}/`);

const humanSize = (bytes?: number | null): string => {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const asAttachment = (m: MediaViewData): Partial<Attachment> => ({
    filename: m.filename || 'attachment',
    contentType: m.contentType || '',
    size: m.size ?? undefined,
});

/**
 * Resolves a media reference to a displayable URL — through the app's
 * attachment store, else `BlueOrangeMedia` — and renders it: inline image,
 * video or audio player, embedded PDF, or a download chip for everything else.
 */
export const MediaView: React.FC<Props> = ({ media, height = 240, compact }) => {
    const mediaClient = useMediaClient();
    const store = useAttachmentStore();
    /** From the app's own store, which may use a protocol of its own. */
    const [storedUrl, setStoredUrl] = useState<string | undefined>();
    const [resolvedUrl, setUrl] = useState<string | undefined>(media.url || undefined);
    // The URL is part of the message (a model or another participant can put
    // anything there), so only a real download location is linked to or shown.
    const url = storedUrl ?? sanitizeUrl(resolvedUrl, { protocols: ['http:', 'https:', 'blob:'] });
    // An inline image may also be a raster data: URL (never SVG).
    const imageUrl = storedUrl ?? sanitizeMediaUrl(resolvedUrl);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        setStoredUrl(undefined);
        if (store?.getUrl && media.uuid) {
            Promise.resolve(store.getUrl({ ...asAttachment(media), uuid: media.uuid }))
                .then((resolved) => {
                    if (!cancelled) setStoredUrl(resolved);
                })
                .catch(() => {
                    if (!cancelled) setFailed(true);
                });
            return () => {
                cancelled = true;
            };
        }
        if (media.url) {
            setUrl(media.url);
            return;
        }
        if (mediaClient && media.mediaId != null) {
            mediaClient
                .getUrlFromMediaId(media.mediaId, 60, isImage(media) ? height : undefined)
                .then((resolved) => {
                    if (!cancelled) setUrl(resolved);
                })
                .catch(() => {
                    if (!cancelled) setFailed(true);
                });
        }
        return () => {
            cancelled = true;
        };
        // The caller often makes `media` anew on each render, so its fields count.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [media.uuid, media.url, media.mediaId, media.contentType, media.mediaType, mediaClient, store, height]);

    const name = media.filename || 'attachment';

    const open =
        store?.open && media.uuid ? () => store.open!({ ...asAttachment(media), uuid: media.uuid! }) : undefined;

    /** What it shows, as a way to see all of it. */
    const linked = (content: React.ReactNode, className: string) => {
        if (open) {
            return (
                <button type="button" className={`${className} blue-orange-llm-media-open`} onClick={open} title={`Open ${name}`}>
                    {content}
                </button>
            );
        }
        return url ? (
            <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
                {content}
            </a>
        ) : (
            <>{content}</>
        );
    };

    if (isImage(media) && imageUrl && !failed) {
        return linked(
            storedUrl ? (
                // Core's Image only loads the protocols it knows.
                <img
                    className="blue-orange-llm-media-image"
                    src={storedUrl}
                    alt={name}
                    style={{ height: compact ? 64 : height }}
                    onError={() => setFailed(true)}
                />
            ) : (
                <Image src={imageUrl} alt={name} height={compact ? 64 : height} borderRadius="8px" fit="cover" />
            ),
            'blue-orange-llm-media-image-link',
        );
    }

    if (isType(media, 'video') && url && !failed) {
        return (
            <video
                className="blue-orange-llm-media-video"
                src={url}
                controls
                preload="metadata"
                aria-label={name}
                style={{ maxHeight: compact ? 180 : height }}
                onError={() => setFailed(true)}
            />
        );
    }

    if (isType(media, 'audio') && url && !failed) {
        return (
            <audio className="blue-orange-llm-media-audio" src={url} controls preload="metadata" aria-label={name} onError={() => setFailed(true)} />
        );
    }

    if (isPdf(media) && url && !compact) {
        return (
            <div className="blue-orange-llm-media-pdf">
                <Pdf src={url} />
            </div>
        );
    }

    // Fallback: a file chip (also used while a URL is still resolving).
    const icon = isImage(media)
        ? 'ri-image-line'
        : isPdf(media)
        ? 'ri-file-pdf-2-line'
        : isType(media, 'audio')
        ? 'ri-music-2-line'
        : isType(media, 'video')
        ? 'ri-film-line'
        : 'ri-file-3-line';

    const chip = (
        <div className="blue-orange-llm-media-chip">
            <IconFromClass icon={icon} className="blue-orange-llm-media-chip-icon" />
            <div className="blue-orange-llm-media-chip-meta">
                <span className="blue-orange-llm-media-chip-name">{name}</span>
                {media.size ? (
                    <span className="blue-orange-llm-media-chip-size">{humanSize(media.size)}</span>
                ) : null}
            </div>
            {url && !open && <Icon icon="download-line" className="blue-orange-llm-media-chip-dl" />}
        </div>
    );

    return linked(chip, 'blue-orange-llm-media-chip-link');
};
