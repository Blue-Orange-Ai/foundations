// ---------------------------------------------------------------------------
// Files the user attached to a message, as the adapters hand them to an agent.
//
// Every attachment is a file on this machine by the time it gets here (the
// app's `resolveAttachments` turned its id into a path). Pictures an agent can
// take go along with the prompt; anything else is named by its path, which an
// agent with tools can open for itself.
// ---------------------------------------------------------------------------

import { promises as fs } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';

/** An attachment on this machine. */
export interface TurnAttachment {
    /** Absolute path. */
    path: string;
    name: string;
    /** Its MIME type, e.g. "image/png". */
    contentType: string;
    size: number;
}

const matches = (bytes: Buffer, at: number, text: string) => bytes.toString('latin1', at, at + text.length) === text;

/**
 * The type of picture a file holds, by its first bytes: a name can be wrong,
 * and a picture declared as another type fails the whole request. Null for
 * anything but the four types every vision model takes.
 */
export const sniffImageType = (bytes: Buffer): string | null => {
    if (bytes.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png';
    if (bytes.toString('hex', 0, 3) === 'ffd8ff') return 'image/jpeg';
    if (matches(bytes, 0, 'GIF87a') || matches(bytes, 0, 'GIF89a')) return 'image/gif';
    if (matches(bytes, 0, 'RIFF') && matches(bytes, 8, 'WEBP')) return 'image/webp';
    return null;
};

/** The picture's type, without reading all of it. Null when it is none, or cannot be read. */
export const imageTypeOf = async (attachment: TurnAttachment): Promise<string | null> => {
    let file: fs.FileHandle | undefined;
    try {
        file = await fs.open(attachment.path, 'r');
        const { buffer } = await file.read(Buffer.alloc(16), 0, 16, 0);
        return sniffImageType(buffer);
    } catch {
        return null;
    } finally {
        await file?.close();
    }
};

export interface InlineData {
    mimeType: string;
    /** base64 */
    data: string;
}

/** The picture itself, when it is one a model takes and is no larger than `maxBytes`. */
export const readInlineImage = async (attachment: TurnAttachment, maxBytes: number): Promise<InlineData | null> => {
    const mimeType = await imageTypeOf(attachment);
    if (!mimeType) return null;
    const { size } = await fs.stat(attachment.path);
    if (size > maxBytes) return null;
    return { mimeType, data: (await fs.readFile(attachment.path)).toString('base64') };
};

/** The path from the agent's folder when the file is in it, else the whole path. */
export const pathFrom = (cwd: string, path: string): string => {
    const rel = relative(cwd, path);
    return !rel || rel.startsWith('..') || isAbsolute(rel) ? path : rel.split(sep).join('/');
};

const humanSize = (bytes: number): string =>
    bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Tells the agent where the files are, for the ones it has to open itself and for using any of them in its work. */
export const attachmentNote = (attachments: TurnAttachment[] | undefined, cwd: string): string | undefined =>
    attachments?.length
        ? [
              '<attached_files>',
              'The user attached these files to the message:',
              ...attachments.map((a) => `- ${pathFrom(cwd, a.path)} (${a.contentType}, ${humanSize(a.size)})`),
              '</attached_files>',
          ].join('\n')
        : undefined;
