// ---------------------------------------------------------------------------
// AttachmentStore — where the files a user attaches are kept.
//
// By default they go to the Blue Orange media service (`media` on the
// provider). An app that keeps them somewhere else, such as a desktop app that
// copies them to a folder its local agent can read, passes a store of its own
// as `attachmentStore`.
// ---------------------------------------------------------------------------

import { Attachment } from './ChatInterfaces';

/** What names a stored file. `uuid` is whatever `upload` returned. */
export type AttachmentReference = Pick<Attachment, 'uuid'> & Partial<Attachment>;

export interface AttachmentStore {
    /**
     * Keep a file. Its `uuid` is sent to the agent in `ChatRequest.attachments`
     * and saved with the message. Reject with an Error whose message can be shown.
     */
    upload(file: File, onProgress: (percent: number) => void): Promise<AttachmentReference>;
    /** The user took a file off the message before sending it. */
    remove?(attachment: AttachmentReference): void;
    /**
     * Where a stored file can be shown from, asked each time it is drawn. It comes
     * from the app and not from a message, so any protocol the page can load works.
     */
    getUrl?(attachment: AttachmentReference): string | undefined | Promise<string | undefined>;
    /** The user clicked an attachment. Without this it opens its URL in a new window. */
    open?(attachment: AttachmentReference): void;
}
