import { FileObject } from '@/api/server/files/loadDirectory';

export type FilePreviewType = 'image' | 'video' | 'audio';

// Extensions we can confidently render inline with a native <img>/<video>/
// <audio> element across the browsers Pyrodactyl targets. Keyed by lowercase
// extension (without the leading dot).
const EXTENSION_PREVIEW: Record<string, FilePreviewType> = {
    // Images
    png: 'image',
    jpg: 'image',
    jpeg: 'image',
    gif: 'image',
    webp: 'image',
    bmp: 'image',
    ico: 'image',
    svg: 'image',
    avif: 'image',
    // Video — browser-playable containers/codecs
    mp4: 'video',
    webm: 'video',
    mov: 'video',
    m4v: 'video',
    ogv: 'video',
    // Audio
    mp3: 'audio',
    wav: 'audio',
    ogg: 'audio',
    oga: 'audio',
    flac: 'audio',
    m4a: 'audio',
    aac: 'audio',
    opus: 'audio',
};

// Describe how (if at all) a file can be previewed inline. Returns null when the
// file should keep its existing behaviour — opening in the code editor for text,
// or download-only for everything else.
//
// Extension wins over the backend mimetype because Wings frequently reports a
// generic application/octet-stream; the mimetype is only a fallback for files
// with an unusual or missing extension.
export const getFilePreviewType = (file: FileObject): FilePreviewType | null => {
    if (!file.isFile) return null;

    const dot = file.name.lastIndexOf('.');
    if (dot > 0) {
        const extension = file.name.slice(dot + 1).toLowerCase();
        const type = EXTENSION_PREVIEW[extension];
        if (type) return type;
    }

    const mime = (file.mimetype.split(';')[0] ?? '').trim().toLowerCase();
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';

    return null;
};
